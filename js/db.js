// 데이터 저장소
// - Firebase 설정이 있으면 Firebase Realtime Database 사용 (반 전체가 함께 씀)
// - 설정이 비어 있으면 '체험 모드' : 이 컴퓨터의 브라우저 안에만 저장 (탭 여러 개로 대전 시험 가능)
import { firebaseConfig } from './config.js';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';

export async function initDB() {
  if (firebaseConfig && firebaseConfig.apiKey && firebaseConfig.databaseURL) {
    return await firebaseDB();
  }
  return localDB();
}

async function firebaseDB() {
  const appMod = await import(FB + 'firebase-app.js');
  const authMod = await import(FB + 'firebase-auth.js');
  const d = await import(FB + 'firebase-database.js');
  const app = appMod.initializeApp(firebaseConfig);
  const auth = authMod.getAuth(app);
  try {
    await authMod.signInAnonymously(auth);
  } catch (e) {
    throw new Error('Firebase 로그인 실패: Authentication에서 "익명(Anonymous)" 로그인을 켰는지 확인해 주세요. (' + e.code + ')');
  }
  const db = d.getDatabase(app);
  let offset = 0;
  d.onValue(d.ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });
  const r = p => d.ref(db, p);
  return {
    mode: 'firebase',
    now: () => Date.now() + offset,
    async get(p) { return (await d.get(r(p))).val(); },
    set: (p, v) => d.set(r(p), v),
    update: (p, obj) => d.update(r(p), obj),
    remove: p => d.remove(r(p)),
    newKey: () => d.push(r('keys')).key,
    async transaction(p, fn) {
      // applyLocally:false — 서버에서 확정되기 전의 값은 화면에 알리지 않음
      // (두 학생이 동시에 제출했을 때 둘 다 '승리'로 보이는 문제 방지)
      const res = await d.runTransaction(r(p), cur => fn(cur), { applyLocally: false });
      return { committed: res.committed, value: res.snapshot.val() };
    },
    on(p, cb) { return d.onValue(r(p), s => cb(s.val())); },
    onDisconnectSet: (p, v) => d.onDisconnect(r(p)).set(v),
    onDisconnectRemove: p => d.onDisconnect(r(p)).remove(),
    cancelDisconnect: p => d.onDisconnect(r(p)).cancel(),
  };
}

function localDB() {
  const KEY = 'ssaki-demo-db';
  let memory = null; // 저장소를 쓸 수 없는 환경이면 메모리에만 보관
  const load = () => { if (memory) return JSON.parse(JSON.stringify(memory)); try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return memory ? JSON.parse(JSON.stringify(memory)) : {}; } };
  const save = root => { try { localStorage.setItem(KEY, JSON.stringify(root)); } catch (e) { memory = root; } notify(); };
  const parts = p => p.split('/').filter(Boolean);
  const getAt = (root, p) => parts(p).reduce((o, k) => (o == null ? null : (o[k] ?? null)), root);
  const clean = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  function setAt(root, p, v) {
    const ks = parts(p);
    if (!ks.length) return clean(v) || {};
    let o = root;
    for (let i = 0; i < ks.length - 1; i++) {
      if (typeof o[ks[i]] !== 'object' || o[ks[i]] === null) o[ks[i]] = {};
      o = o[ks[i]];
    }
    const last = ks[ks.length - 1];
    if (v === null || v === undefined) delete o[last]; else o[last] = clean(v);
    return root;
  }
  const listeners = new Set();
  function notify() {
    const root = load();
    for (const l of listeners) {
      const v = getAt(root, l.p);
      const s = JSON.stringify(v);
      if (s !== l.last) { l.last = s; l.cb(clean(v)); }
    }
  }
  window.addEventListener('storage', e => { if (e.key === KEY) notify(); });
  const disconnectOps = new Map();
  window.addEventListener('pagehide', () => {
    let root = load();
    for (const [p, v] of disconnectOps) root = setAt(root, p, v);
    try { localStorage.setItem(KEY, JSON.stringify(root)); } catch (e) {}
  });
  let n = 0;
  // 여러 탭이 동시에 고쳐 쓰지 않도록 잠금
  const locked = fn => (navigator.locks ? navigator.locks.request('ssaki-demo-db', async () => fn()) : Promise.resolve().then(fn));
  return {
    mode: 'local',
    now: () => Date.now(),
    async get(p) { return clean(getAt(load(), p)); },
    set: (p, v) => locked(() => save(setAt(load(), p, v))),
    update: (p, obj) => locked(() => {
      let root = load();
      for (const [k, v] of Object.entries(obj)) root = setAt(root, p.replace(/\/$/, '') + '/' + k, v);
      save(root);
    }),
    remove: p => locked(() => save(setAt(load(), p, null))),
    newKey: () => 'k' + Date.now().toString(36) + (n++).toString(36) + Math.random().toString(36).slice(2, 6),
    transaction: (p, fn) => locked(() => {
      const root = load();
      const res = fn(clean(getAt(root, p)));
      if (res === undefined) return { committed: false, value: getAt(root, p) };
      save(setAt(root, p, res));
      return { committed: true, value: clean(res) };
    }),
    on(p, cb) {
      const l = { p, cb, last: undefined };
      listeners.add(l);
      setTimeout(() => { const v = getAt(load(), p); l.last = JSON.stringify(v); cb(clean(v)); }, 0);
      return () => listeners.delete(l);
    },
    async onDisconnectSet(p, v) { disconnectOps.set(p, v); },
    async onDisconnectRemove(p) { disconnectOps.set(p, null); },
    async cancelDisconnect(p) { disconnectOps.delete(p); },
  };
}

export async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
