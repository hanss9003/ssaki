// 3D로 쌓기나무를 쌓는 판
// 왼쪽 클릭: 쌓기 / 오른쪽 클릭(또는 빼기 모드): 빼기 / 끌기: 돌려 보기
import * as THREE from '../lib/three.module.min.js';
import { emptyGrid } from './puzzle.js';

// 개수 맞히기 문제에서 쓰는 고정 시점 (교과서 그림처럼 한 방향에서 봄)
export const FIXED_VIEW = { theta: 0.6, phi: 0.6 };
const viewRadius = n => n * 1.75 + 2.2;
const viewTargetY = n => (n <= 3 ? 0.6 : 0.8);
export function fixedCameraPos(n) {
  const r = viewRadius(n), { theta, phi } = FIXED_VIEW;
  return new THREE.Vector3(r * Math.sin(theta) * Math.cos(phi), viewTargetY(n) + r * Math.sin(phi), r * Math.cos(theta) * Math.cos(phi));
}

// 고정 시점에서 모든 줄의 맨 위 쌓기나무 윗면이 보이는지 확인
// (보여야 그림과 위에서 본 모양만으로 개수를 하나로 정할 수 있음)
export function columnTopsVisible(heights) {
  const n = heights.length, o = (n - 1) / 2;
  const cam = fixedCameraPos(n);
  const boxes = [];
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) for (let y = 0; y < heights[z][x]; y++) {
    boxes.push({ x, z, y, box: new THREE.Box3(new THREE.Vector3(x - o - 0.5, y, z - o - 0.5), new THREE.Vector3(x - o + 0.5, y + 1, z - o + 0.5)) });
  }
  const ray = new THREE.Ray(), hitPt = new THREE.Vector3();
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    const h = heights[z][x];
    if (!h) continue;
    let seen = 0;
    for (const [dx, dz] of [[0, 0], [-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) {
      const p = new THREE.Vector3(x - o + dx, h, z - o + dz);
      ray.origin.copy(cam); ray.direction.copy(p).sub(cam).normalize();
      const dist = p.distanceTo(cam);
      let best = Infinity, who = null;
      for (const b of boxes) {
        if (ray.intersectBox(b.box, hitPt)) {
          const d = hitPt.distanceTo(cam);
          if (d < best) { best = d; who = b; }
        }
      }
      if (who && who.x === x && who.z === z && who.y === h - 1 && Math.abs(best - dist) < 0.02) seen++;
    }
    if (seen < 3) return false;
  }
  return true;
}

export class Builder3D {
  constructor(container, { size = 5, maxH = 4, onChange = () => {} } = {}) {
    this.container = container;
    this.size = size;
    this.maxH = maxH;
    this.onChange = onChange;
    this.heights = emptyGrid(size, size);
    this.eraseMode = false;
    this.locked = false;
    this.frozen = false; // true: 돌리기·쌓기 모두 막음 (개수 맞히기 그림)

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.classList.add('builder-canvas');

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.55));
    const sun = new THREE.DirectionalLight(0xffffff, 1.9);
    sun.position.set(4, 9, 6);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.7);
    fill.position.set(-6, 3, -4);
    this.scene.add(fill);

    this.boxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.edgeGeo = new THREE.EdgesGeometry(this.boxGeo);
    this.cubeMat = new THREE.MeshLambertMaterial({ color: '#f3c37c' });
    this.edgeMat = new THREE.LineBasicMaterial({ color: '#7a4f1d' });

    this.blockGroup = new THREE.Group();
    this.scene.add(this.blockGroup);
    this.floorGroup = new THREE.Group();
    this.scene.add(this.floorGroup);
    this.buildFloor();
    // 글꼴을 다 불러온 뒤 이름표 다시 그리기
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { this.buildFloor(); this.needsRender = true; });

    // 미리보기 상자
    this.ghost = new THREE.Mesh(this.boxGeo, new THREE.MeshBasicMaterial({ color: '#4c9bf0', transparent: true, opacity: 0.35, depthWrite: false }));
    this.ghostEdge = new THREE.LineSegments(this.edgeGeo, new THREE.LineBasicMaterial({ color: '#2f78d0' }));
    this.ghost.add(this.ghostEdge);
    this.ghost.scale.setScalar(1.02);
    this.ghost.visible = false;
    this.scene.add(this.ghost);

    this.theta = 0.6;   // 좌우 각도 (0 = 앞)
    this.phi = 0.6;     // 위아래 각도
    this.radius = size * 1.75 + 2.2;
    this.target = new THREE.Vector3(0, 0.7, 0);
    this.anim = null;
    this.updateCamera();

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.bindEvents();

    this.needsRender = true;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      if (this.anim) this.stepAnim();
      if (this.needsRender) { this.renderer.render(this.scene, this.camera); this.needsRender = false; }
    };
    loop();
  }

  cellPos(x, z) {
    const o = (this.size - 1) / 2;
    return [x - o, z - o];
  }

  buildFloor() {
    const s = this.size;
    this.floorGroup.clear();
    this.floorTiles = [];
    const tileGeo = new THREE.PlaneGeometry(0.94, 0.94);
    const matA = new THREE.MeshLambertMaterial({ color: '#fffaf0' });
    const matB = new THREE.MeshLambertMaterial({ color: '#eaf7ee' });
    for (let z = 0; z < s; z++) for (let x = 0; x < s; x++) {
      const t = new THREE.Mesh(tileGeo, (x + z) % 2 ? matA : matB);
      t.rotation.x = -Math.PI / 2;
      const [px, pz] = this.cellPos(x, z);
      t.position.set(px, 0.001, pz);
      t.userData = { floor: true, x, z };
      this.floorGroup.add(t);
      this.floorTiles.push(t);
    }
    // 나무 받침판
    const base = new THREE.Mesh(new THREE.BoxGeometry(s + 0.4, 0.3, s + 0.4), new THREE.MeshLambertMaterial({ color: '#d9a066' }));
    base.position.y = -0.152;
    this.floorGroup.add(base);
    const baseEdge = new THREE.LineSegments(new THREE.EdgesGeometry(base.geometry), new THREE.LineBasicMaterial({ color: '#9a6a32' }));
    base.add(baseEdge);

    // 방향 표시 (둥근 이름표)
    const label = (text, color, x, z, rotZ) => {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.strokeStyle = color; g.lineWidth = 10;
      g.beginPath(); g.roundRect(18, 14, 220, 100, 50); g.fill(); g.stroke();
      g.fillStyle = color;
      g.font = '80px "Jua", "Pretendard", "Noto Sans KR", "Malgun Gothic", sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, 128, 70);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = rotZ;
      m.position.set(x, 0.02, z);
      this.floorGroup.add(m);
    };
    label('앞', '#e07b12', 0, s / 2 + 0.75, 0);
    label('옆', '#2f9a3f', s / 2 + 0.75, 0, Math.PI / 2);
  }

  // 판 크기 바꾸기 (3×3, 5×5)
  setSize(n) {
    if (n === this.size) return;
    this.size = n;
    this.maxH = n;
    this.heights = emptyGrid(n, n);
    this.buildFloor();
    this.radius = n * 1.75 + 2.2;
    this.target.set(0, n <= 3 ? 0.6 : 0.8, 0);
    this.updateCamera();
    this.rebuildBlocks();
    this.onChange(this.heights);
  }

  rebuildBlocks() {
    this.blockGroup.clear();
    this.cubes = [];
    for (let z = 0; z < this.size; z++) for (let x = 0; x < this.size; x++) {
      for (let y = 0; y < this.heights[z][x]; y++) {
        const m = new THREE.Mesh(this.boxGeo, this.cubeMat);
        const [px, pz] = this.cellPos(x, z);
        m.position.set(px, y + 0.5, pz);
        m.userData = { x, z, y };
        m.add(new THREE.LineSegments(this.edgeGeo, this.edgeMat));
        this.blockGroup.add(m);
        this.cubes.push(m);
      }
    }
    this.needsRender = true;
  }

  setHeights(h) {
    this.heights = emptyGrid(this.size, this.size);
    // 가운데에 놓기
    const d = h.length, w = h[0].length;
    const oz = Math.floor((this.size - d) / 2), ox = Math.floor((this.size - w) / 2);
    for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
      if (oz + z >= 0 && ox + x >= 0 && oz + z < this.size && ox + x < this.size) this.heights[oz + z][ox + x] = h[z][x];
    }
    this.rebuildBlocks();
    this.onChange(this.heights);
  }

  setCell(x, z, v) {
    v = Math.max(0, Math.min(this.maxH, v));
    if (this.heights[z][x] === v) return;
    this.heights[z][x] = v;
    this.rebuildBlocks();
    this.onChange(this.heights);
  }

  clear() {
    this.heights = emptyGrid(this.size, this.size);
    this.rebuildBlocks();
    this.onChange(this.heights);
  }

  // 마우스가 가리키는 곳 찾기
  pick(ev) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
    this.pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects([...(this.cubes || []), ...this.floorTiles], false);
    if (!hits.length) return null;
    const hit = hits[0];
    const u = hit.object.userData;
    if (u.floor) return { add: { x: u.x, z: u.z }, remove: null };
    const n = hit.face.normal;
    let ax = u.x, az = u.z;
    if (n.y > 0.5) { /* 위에 올리기 */ }
    else if (n.y < -0.5) { return { add: null, remove: { x: u.x, z: u.z } }; }
    else if (Math.abs(n.x) > 0.5) ax += Math.sign(n.x);
    else az += Math.sign(n.z);
    const inside = ax >= 0 && az >= 0 && ax < this.size && az < this.size;
    return { add: inside ? { x: ax, z: az } : null, remove: { x: u.x, z: u.z } };
  }

  showGhost(p, erase) {
    this.ghost.visible = false;
    if (p && !this.locked && !this.frozen) {
      if (erase && p.remove) {
        const h = this.heights[p.remove.z][p.remove.x];
        if (h > 0) {
          const [px, pz] = this.cellPos(p.remove.x, p.remove.z);
          this.ghost.position.set(px, h - 0.5, pz);
          this.ghost.material.color.set('#f06a6a'); this.ghostEdge.material.color.set('#c0392b');
          this.ghost.visible = true;
        }
      } else if (!erase && p.add) {
        const h = this.heights[p.add.z][p.add.x];
        if (h < this.maxH) {
          const [px, pz] = this.cellPos(p.add.x, p.add.z);
          this.ghost.position.set(px, h + 0.5, pz);
          this.ghost.material.color.set('#4c9bf0'); this.ghostEdge.material.color.set('#2f78d0');
          this.ghost.visible = true;
        }
      }
    }
    this.needsRender = true;
  }

  bindEvents() {
    const el = this.renderer.domElement;
    let down = null;
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('pointerdown', e => {
      if (this.frozen) return;
      down = { x: e.clientX, y: e.clientY, button: e.button, theta: this.theta, phi: this.phi, moved: false };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', e => {
      if (down) {
        const dx = e.clientX - down.x, dy = e.clientY - down.y;
        if (!down.moved && Math.hypot(dx, dy) > 6) down.moved = true;
        if (down.moved) {
          this.anim = null;
          this.theta = down.theta - dx * 0.008;
          this.phi = Math.max(0.05, Math.min(1.55, down.phi + dy * 0.008));
          this.updateCamera();
          this.ghost.visible = false;
        }
        return;
      }
      this.showGhost(this.pick(e), this.eraseMode);
    });
    el.addEventListener('pointerup', e => {
      if (!down) return;
      const d = down; down = null;
      if (d.moved || this.locked) return;
      const p = this.pick(e);
      if (!p) return;
      const erase = this.eraseMode || d.button === 2;
      if (erase && p.remove) this.setCell(p.remove.x, p.remove.z, this.heights[p.remove.z][p.remove.x] - 1);
      else if (!erase && p.add) this.setCell(p.add.x, p.add.z, this.heights[p.add.z][p.add.x] + 1);
      this.showGhost(this.pick(e), this.eraseMode);
    });
    el.addEventListener('pointerleave', () => { this.ghost.visible = false; this.needsRender = true; });
    el.addEventListener('wheel', e => {
      e.preventDefault();
      if (this.frozen) return;
      this.radius = Math.max(this.size * 1.1, Math.min(this.size * 3.5, this.radius + Math.sign(e.deltaY) * 0.8));
      this.updateCamera();
    }, { passive: false });
  }

  updateCamera() {
    const { theta, phi, radius, target } = this;
    this.camera.position.set(
      target.x + radius * Math.sin(theta) * Math.cos(phi),
      target.y + radius * Math.sin(phi),
      target.z + radius * Math.cos(theta) * Math.cos(phi)
    );
    this.camera.lookAt(target);
    this.needsRender = true;
  }

  // 고정 시점으로 바로 맞추기
  setFixedView() {
    this.anim = null;
    this.theta = FIXED_VIEW.theta;
    this.phi = FIXED_VIEW.phi;
    this.radius = viewRadius(this.size);
    this.target.set(0, viewTargetY(this.size), 0);
    this.updateCamera();
  }

  // 정해진 방향으로 돌리기: 'front' | 'side' | 'top' | 'default'
  look(dir) {
    const goals = {
      front: [0, 0.12], side: [Math.PI / 2, 0.12], top: [0, 1.55], default: [0.6, 0.6],
    };
    let [t, p] = goals[dir] || goals.default;
    // 가까운 쪽으로 돌기
    const twoPi = Math.PI * 2;
    while (t - this.theta > Math.PI) t -= twoPi;
    while (this.theta - t > Math.PI) t += twoPi;
    this.anim = { t0: this.theta, p0: this.phi, t1: t, p1: p, start: performance.now(), dur: 450 };
  }

  stepAnim() {
    const a = this.anim;
    let k = (performance.now() - a.start) / a.dur;
    if (k >= 1) { k = 1; this.anim = null; }
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    this.theta = a.t0 + (a.t1 - a.t0) * e;
    this.phi = a.p0 + (a.p1 - a.p0) * e;
    this.updateCamera();
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
