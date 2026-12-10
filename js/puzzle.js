// 쌓기나무 문제 생성과 채점
// 좌표: heights[z][x]  (x: 왼쪽→오른쪽, z: 뒤(0)→앞(D-1))
// 앞에서 본 모양: 앞(+z)에서 뒤를 바라봄 → 가로축 x(왼→오)
// 옆에서 본 모양: 오른쪽(+x)에서 왼쪽을 바라봄 → 가로축 왼쪽이 '앞', 오른쪽이 '뒤'

export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// size: 판 크기 (문제 그림 칸, 3D 쌓기 판, 수로 쌓기 판이 모두 같은 크기)
export const LEVELS = {
  easy:   { label: '쉬움',   size: 3, minB: 4,  maxB: 7,  maxH: 2 },
  normal: { label: '보통',   size: 3, minB: 6,  maxB: 10, maxH: 3 },
  hard:   { label: '어려움', size: 5, minB: 10, maxB: 15, maxH: 3 },
};

const randInt = (rand, a, b) => a + Math.floor(rand() * (b - a + 1));

export function emptyGrid(d, w) {
  return Array.from({ length: d }, () => Array(w).fill(0));
}

export function countBlocks(h) {
  return h.reduce((s, row) => s + row.reduce((a, b) => a + b, 0), 0);
}

export function maxHeight(h) {
  return Math.max(0, ...h.flat());
}

// 쌓은 부분만 남기고 잘라내기
export function trim(h) {
  const D = h.length, W = h[0].length;
  let z0 = D, z1 = -1, x0 = W, x1 = -1;
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    if (h[z][x] > 0) { z0 = Math.min(z0, z); z1 = Math.max(z1, z); x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  }
  if (z1 < 0) return [[0]];
  const out = [];
  for (let z = z0; z <= z1; z++) out.push(h[z].slice(x0, x1 + 1));
  return out;
}

// 위·앞·옆에서 본 모양
// doTrim=true : 쌓은 부분만 잘라서 비교(채점용, 판 위 어디에 쌓아도 같은 모양이면 정답)
// doTrim=false: 판 크기 그대로(문제 그림용)
export function getViews(hRaw, doTrim = true) {
  const h = doTrim ? trim(hRaw) : hRaw;
  const D = h.length, W = h[0].length;
  const H = maxHeight(h);
  const top = h.map(row => row.map(v => v > 0));
  const front = Array.from({ length: W }, (_, x) => Math.max(...h.map(row => row[x])));
  // 옆(오른쪽): 왼쪽 칸 = 앞줄(z=D-1)
  const side = Array.from({ length: D }, (_, i) => Math.max(...h[D - 1 - i]));
  return { top, front, side, H, W, D };
}

export function viewsEqual(a, b) {
  const va = getViews(a), vb = getViews(b);
  return {
    top: JSON.stringify(va.top) === JSON.stringify(vb.top),
    front: JSON.stringify(va.front) === JSON.stringify(vb.front),
    side: JSON.stringify(va.side) === JSON.stringify(vb.side),
  };
}

// 층별로 나타낸 모양: layers[k] = (k+1)층에 놓인 칸
export function getLayers(hRaw, doTrim = true) {
  const h = doTrim ? trim(hRaw) : hRaw;
  const H = maxHeight(h);
  const layers = [];
  for (let k = 1; k <= H; k++) layers.push(h.map(row => row.map(v => v >= k)));
  return layers;
}

export function sameShape(a, b) {
  return JSON.stringify(trim(a)) === JSON.stringify(trim(b));
}

// 문제 만들기
export function generatePuzzle(levelKey, rand = Math.random, type = 'views') {
  const L = LEVELS[levelKey] || LEVELS.easy;
  for (let attempt = 0; attempt < 200; attempt++) {
    const total = randInt(rand, L.minB, L.maxB);
    const minCells = Math.max(3, Math.ceil(total / L.maxH));
    const maxCells = Math.min(total, L.size * L.size, Math.max(minCells, total - 1));
    if (minCells > maxCells) continue;
    const cells = randInt(rand, minCells, maxCells);

    // 연결된 바닥 모양 만들기
    const g = emptyGrid(L.size, L.size);
    const sz = Math.floor(rand() * L.size), sx = Math.floor(rand() * L.size);
    g[sz][sx] = 1;
    const list = [[sz, sx]];
    let guard = 0;
    while (list.length < cells && guard++ < 500) {
      const [cz, cx] = list[Math.floor(rand() * list.length)];
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const [dz, dx] = dirs[Math.floor(rand() * 4)];
      const nz = cz + dz, nx = cx + dx;
      if (nz < 0 || nx < 0 || nz >= L.size || nx >= L.size || g[nz][nx]) continue;
      g[nz][nx] = 1; list.push([nz, nx]);
    }
    if (list.length < cells) continue;

    // 남은 쌓기나무 올리기
    let remain = total - cells;
    guard = 0;
    while (remain > 0 && guard++ < 500) {
      const [cz, cx] = list[Math.floor(rand() * list.length)];
      if (g[cz][cx] < L.maxH) { g[cz][cx]++; remain--; }
    }
    if (remain > 0) continue;

    const t = trim(g);
    if (t.length < 2 || t[0].length < 2) continue;
    if (L.maxH > 1 && maxHeight(t) < 2) continue;
    return { type, level: levelKey, size: L.size, heights: g, count: total };
  }
  // 예비 문제
  const g = emptyGrid(L.size, L.size);
  g[0][0] = 2; g[0][1] = 1; g[1][0] = 1;
  return { type, level: levelKey, size: L.size, heights: g, count: 4 };
}

// 채점
export function checkAnswer(puzzle, built) {
  const n = countBlocks(built);
  if (puzzle.type === 'layers') {
    const ok = sameShape(puzzle.heights, built);
    return { ok, countOk: n === puzzle.count, n, detail: null };
  }
  const eq = viewsEqual(puzzle.heights, built);
  const countOk = n === puzzle.count;
  return { ok: eq.top && eq.front && eq.side && countOk, countOk, n, detail: eq };
}

// 개수 맞히기 문제: 고정 그림에서 모든 줄의 맨 위가 보이는 모양만 고름
export function generateCountPuzzle(levelKey, rand, isVisible) {
  let last = null;
  for (let i = 0; i < 300; i++) {
    const p = generatePuzzle(levelKey, rand, 'count');
    last = p;
    if (!isVisible || isVisible(p.heights)) return p;
  }
  return last;
}
