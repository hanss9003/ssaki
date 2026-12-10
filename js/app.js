import { initDB, sha256 } from './db.js';
import { GAME_TITLE } from './config.js';
import { generatePuzzle, generateCountPuzzle, checkAnswer, LEVELS, makeRng, countBlocks, getLayers } from './puzzle.js';
import { viewsHtml, layersHtml, numbersHtml, topViewHtml } from './views2d.js';
import { Builder3D, columnTopsVisible } from './builder3d.js';
import { TIERS, POINTS, tierBadge, nextTierInfo, tierOfStudent, rankOfStudent, tierRuleText, studentBadge, matchTier, isPlaced, gamesOf, PLACEMENT_GAMES } from './tiers.js';
import { buddy, buddyStack, menuArt, confetti, tierIcon } from './art.js';

const $ = s => document.querySelector(s);
const sess = {
  get: k => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} },
  del: k => { try { sessionStorage.removeItem(k); } catch {} },
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const MASTER = 4;             // 마스터 티어 번호
const ROUND_TIME = 40000;    // 한 판 제한 시간 (40초)
const fmtTime = ms => { const t = Math.ceil(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

let db;
let me = null;
let students = {};
let current = '';
let leaveHooks = [];
let builder = null;
let play = null;
let teacherOk = false;

/* ---------- 공통 ---------- */
function show(id) {
  leaveHooks.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  leaveHooks = [];
  document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== 'scr-' + id; });
  current = id;
  $('#userbox').hidden = !me || id === 'login' || id === 'teacher';
}

function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}

function modal(html, buttons = [{ label: '확인', cls: 'primary', value: true }]) {
  return new Promise(resolve => {
    $('#modal-box').innerHTML = html + `<div class="modal-actions">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${b.label}</button>`).join('')}</div>`;
    $('#modal').hidden = false;
    modal.resolve = v => { modal.resolve = null; resolve(v); };
    $('#modal-box').querySelectorAll('.modal-actions button').forEach(btn => {
      btn.onclick = () => { $('#modal').hidden = true; modal.resolve && modal.resolve(buttons[+btn.dataset.i].value); };
    });
  });
}
const confirmBox = (msg, ok = '확인') => modal(`<p>${msg}</p>`, [{ label: '취소', value: false }, { label: ok, cls: 'primary', value: true }]);

function segValue(el) { return el.querySelector('button.on')?.dataset.v; }
function bindSeg(el, onChange) {
  el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    el.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    onChange && onChange(b.dataset.v);
  }));
}

const myData = () => students[me] || {};

function sortedStudents() {
  return Object.entries(students).map(([id, s]) => ({ id, ...s }))
    .sort((a, b) => (a.num || 999) - (b.num || 999) || String(a.name).localeCompare(b.name, 'ko'));
}

/* ---------- 시작 ---------- */
async function boot() {
  document.title = GAME_TITLE;
  $('#logo-text').textContent = GAME_TITLE;
  $('#logo-art').innerHTML = buddy('wood', 'happy', 40);
  $('#login-hero').innerHTML = buddyStack(200);
  $('#loading-art').innerHTML = buddy('wood', 'wink', 90);
  document.querySelectorAll('[data-art]').forEach(el => { el.innerHTML = menuArt[el.dataset.art](); });
  $('#queue-art').innerHTML = `<div class="hop">${buddy('sky', 'wow', 78)}</div><div class="hop">${buddy('wood', 'happy', 78)}</div><div class="hop">${buddy('pink', 'wink', 78)}</div>`;
  try {
    db = await initDB();
  } catch (e) {
    $('#loading-msg').textContent = e.message;
    return;
  }
  if (db.mode === 'local') {
    $('#demo-banner').hidden = false;
    // 체험 모드에서만 시험용 도구 (주소 끝에 ?debug=1)
    if (new URLSearchParams(location.search).has('debug')) window.ssakiDebug = () => ({ play, builder });
  }

  let first = true;
  await new Promise(resolve => {
    db.on('students', v => {
      students = v || {};
      if (first) { first = false; resolve(); return; }
      onStudentsChanged();
    });
  });

  const saved = sess.get('ssaki-me');
  if (saved && students[saved]) { me = saved; goLobby(); }
  else goLogin();
}

function onStudentsChanged() {
  if (me && !students[me]) { logout(); return; }
  renderUserbox();
  if (current === 'login') renderLogin();
  if (current === 'lobby') renderLobby();
  if (current === 'ranking') renderRanking();
  if (current === 'teacher' && teacherOk) renderTeacher();
}

function renderUserbox() {
  if (!me) return;
  const s = myData();
  $('#user-name').textContent = s.name || '';
  $('#user-tier').innerHTML = studentBadge(me, students, true);
  $('#user-points').textContent = (s.points || 0) + '점';
}

function logout() {
  me = null;
  sess.del('ssaki-me');
  goLogin();
}

/* ---------- 로그인 ---------- */
// 아이디 + 비밀번호로 로그인. 여러 번 틀리면 잠시 입력을 막음
const normId = v => String(v || '').trim().toLowerCase();
const LOCK_KEY = 'ssaki-login-fail';
function failInfo() { try { return JSON.parse(localStorage.getItem(LOCK_KEY)) || { n: 0, until: 0 }; } catch { return { n: 0, until: 0 }; } }
function saveFail(f) { try { localStorage.setItem(LOCK_KEY, JSON.stringify(f)); } catch {} }
let lockTimer = null;
function goLogin() {
  show('login');
  showSignup(false);
  $('#login-id').value = '';
  $('#login-pw').value = '';
  $('#login-msg').textContent = Object.keys(students).length ? '' : '아직 등록된 학생이 없어요. 선생님 화면에서 학생 명단을 먼저 등록해 주세요.';
  renderLogin();
  setTimeout(() => $('#login-id').focus(), 50);
}
function renderLogin() {
  clearInterval(lockTimer);
  const tick = () => {
    const left = Math.ceil((failInfo().until - Date.now()) / 1000);
    const locked = left > 0;
    $('#login-btn').disabled = locked;
    if (locked) $('#login-msg').textContent = `비밀번호를 여러 번 틀렸어요. ${left}초 뒤에 다시 해 보세요.`;
    else if ($('#login-btn').dataset.wasLocked) { $('#login-msg').textContent = ''; }
    $('#login-btn').dataset.wasLocked = locked ? '1' : '';
    if (!locked) clearInterval(lockTimer);
  };
  tick();
  lockTimer = setInterval(tick, 500);
}
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = failInfo();
  if (f.until > Date.now()) return;
  const lid = normId($('#login-id').value), pw = $('#login-pw').value.trim();
  if (!lid || !pw) { $('#login-msg').textContent = '아이디와 비밀번호를 모두 입력하세요.'; return; }
  const found = Object.entries(students).find(([, s]) => normId(s.loginId) === lid);
  if (found && (await sha256(found[0] + ':' + pw)) === found[1].pinHash) {
    saveFail({ n: 0, until: 0 });
    me = found[0];
    sess.set('ssaki-me', me);
    goLobby();
    return;
  }
  f.n = (f.n || 0) + 1;
  if (f.n >= 5) { f.until = Date.now() + 30000; f.n = 0; }
  saveFail(f);
  $('#login-msg').textContent = '아이디 또는 비밀번호가 맞지 않아요. 처음이라면 아래 \'처음 왔어요\'를 눌러 계정을 만드세요.';
  $('#login-pw').value = '';
  $('#login-pw').focus();
  renderLogin();
});
/* ---------- 처음 온 학생: 계정 만들기 ---------- */
const ID_RE = /^[a-z0-9_.-]{2,20}$/;
const PW_RE = /^\S{4,12}$/;
let signupId = null;
function showSignup(on) {
  $('#login-form').hidden = on;
  $('#signup').hidden = !on;
  $('#login-sub').textContent = on ? '선생님이 등록한 내 이름을 찾아 계정을 만들어요.' : '내 아이디와 비밀번호를 입력하세요.';
  if (on) renderSignupNames();
}
function renderSignupNames() {
  signupId = null;
  $('#signup-pick').hidden = false;
  $('#signup-form').hidden = true;
  $('#signup-msg').textContent = '';
  const list = sortedStudents().filter(s => !s.loginId);
  $('#signup-names').innerHTML = list.length
    ? list.map(s => `<button type="button" data-id="${s.id}">${esc(s.name)}</button>`).join('')
    : '<p class="muted">계정을 만들 이름이 없어요. 이미 계정이 있으면 로그인 화면에서 들어가세요.</p>';
  $('#signup-names').querySelectorAll('button').forEach(b => b.onclick = () => {
    signupId = b.dataset.id;
    $('#signup-name').textContent = students[signupId]?.name || '';
    $('#signup-pick').hidden = true;
    $('#signup-form').hidden = false;
    $('#su-id').value = ''; $('#su-pw').value = ''; $('#su-pw2').value = '';
    $('#su-id').focus();
  });
}
$('#btn-first').onclick = () => showSignup(true);
$('#btn-signup-back').onclick = () => showSignup(false);
$('#signup-form').addEventListener('submit', async e => {
  e.preventDefault();
  const msg = t => { $('#signup-msg').textContent = t; };
  const id = signupId;
  if (!id || !students[id]) return renderSignupNames();
  const lid = normId($('#su-id').value), pw = $('#su-pw').value.trim(), pw2 = $('#su-pw2').value.trim();
  if (!ID_RE.test(lid)) return msg('아이디는 영어 소문자·숫자로 2~20자로 만들어 주세요.');
  if (!PW_RE.test(pw)) return msg('비밀번호는 띄어쓰기 없이 4~12자로 만들어 주세요.');
  if (pw !== pw2) return msg('두 비밀번호가 달라요. 다시 입력해 주세요.');
  if (Object.entries(students).some(([k, o]) => k !== id && normId(o.loginId) === lid)) return msg('다른 친구가 이미 쓰는 아이디예요. 다른 아이디로 만들어 주세요.');
  const pinHash = await sha256(id + ':' + pw);
  let taken = false;
  await db.transaction('students/' + id, st => {
    if (!st) return st;
    if (st.loginId) { taken = true; return; }
    st.loginId = lid;
    st.pinHash = pinHash;
    return st;
  });
  if (taken) return msg('이 이름은 이미 계정이 만들어졌어요. 내 계정이 아니라면 선생님께 말씀드리세요.');
  me = id;
  sess.set('ssaki-me', me);
  toast(`계정을 만들었어요! 아이디: ${lid}`, 3500);
  goLobby();
});

/* ---------- 비밀번호 바꾸기 (로비) ---------- */
$('#btn-pw-change').onclick = async () => {
  const ok = await modal(`<h2 style="font-size:26px">비밀번호 바꾸기</h2>
    <div class="pw-form">
      <label>지금 비밀번호<input type="password" id="pc-old" autocomplete="current-password"></label>
      <label>새 비밀번호 <small>4~12자</small><input type="password" id="pc-new" autocomplete="new-password"></label>
      <label>새 비밀번호 한 번 더<input type="password" id="pc-new2" autocomplete="new-password"></label>
    </div>`, [{ label: '취소', value: false }, { label: '바꾸기', cls: 'primary', value: true }]);
  if (!ok) return;
  const o = document.getElementById('pc-old').value.trim(), n = document.getElementById('pc-new').value.trim(), n2 = document.getElementById('pc-new2').value.trim();
  if ((await sha256(me + ':' + o)) !== myData().pinHash) { toast('지금 비밀번호가 맞지 않아요.'); return; }
  if (!PW_RE.test(n)) { toast('새 비밀번호는 띄어쓰기 없이 4~12자로 해 주세요.'); return; }
  if (n !== n2) { toast('새 비밀번호 두 개가 달라요.'); return; }
  await db.set(`students/${me}/pinHash`, await sha256(me + ':' + n));
  toast('비밀번호를 바꿨어요.');
};

$('#btn-logout').onclick = logout;
$('#go-home').onclick = () => {
  if (current === 'play' && play?.mode === 'battle') return;
  if (current === 'queue') return;
  if (me) goLobby(); else goLogin();
};

/* ---------- 로비 ---------- */
function goLobby() { show('lobby'); renderUserbox(); renderLobby(); }
function renderLobby() {
  const s = myData();
  const p = s.points || 0;
  $('#lobby-name').textContent = s.name || '';
  const placed = isPlaced(s);
  const ti = placed ? tierOfStudent(me, students) : 0;
  $('#lobby-avatar').innerHTML = placed
    ? buddy(['wood', 'sky', 'lemon', 'violet', 'pink'][ti], ti === 4 ? 'cool' : 'happy', 96)
    : buddy('sky', 'wow', 96);
  $('#lobby-tier').innerHTML = studentBadge(me, students);
  $('#lobby-rank').textContent = placed ? `우리 반 ${rankOfStudent(me, students)}등` : '배치고사 중이에요';
  $('#lobby-points').textContent = p;
  const nx = nextTierInfo(me, students);
  if (!placed) {
    const left = PLACEMENT_GAMES - gamesOf(s);
    $('#lobby-next').textContent = `대전을 ${left}판 더 하면 승점 순위에 따라 티어가 정해져요!`;
  } else if (nx) {
    $('#lobby-bar').parentElement.hidden = true;
    $('#lobby-next').textContent = `${nx.rank}등 안에 들면 ${nx.name}! (약 ${nx.need}점 더)`;
  } else {
    $('#lobby-bar').parentElement.hidden = true;
    $('#lobby-next').textContent = '우리 반 1등이에요!';
  }
  $('#tier-rule').textContent = tierRuleText();
  $('#rec-win').textContent = s.wins || 0;
  $('#rec-draw').textContent = s.draws || 0;
  $('#rec-lose').textContent = s.losses || 0;
  $('#rec-practice').textContent = s.practice || 0;
}
$('#btn-practice').onclick = () => { show('practice-setup'); updateSetupHelp(); };
$('#btn-battle').onclick = async () => {
  const mode = await modal(`<h2 style="font-size:28px">어떤 대전을 할까요?</h2>
    <p class="muted">같은 대전을 고른 친구와 연결돼요.</p>
    <div class="mode-pick">
      <button class="mode-btn" data-mode="build"><b>쌓기 대전</b><small>위·앞·옆 모양을 보고 먼저 쌓기</small></button>
      <button class="mode-btn" data-mode="count"><b>개수 대전</b><small>쌓기나무가 모두 몇 개인지 먼저 맞히기</small></button>
    </div>`, [{ label: '취소', value: null }]);
  if (mode) startQueue(mode);
};
// 대전 종류 고르기 창의 버튼
document.addEventListener('click', e => {
  const b = e.target.closest('.mode-btn');
  if (!b) return;
  $('#modal').hidden = true;
  if (modal.resolve) modal.resolve(b.dataset.mode);
});
const MODE_NAME = { build: '쌓기 대전', count: '개수 대전' };
$('#btn-ranking').onclick = () => { show('ranking'); renderRanking(); };
$('#btn-ranking-back').onclick = () => goLobby();

/* ---------- 순위표 ---------- */
function renderRanking() {
  const list = Object.entries(students).map(([id, s]) => ({ id, ...s }))
    .sort((a, b) => (b.points || 0) - (a.points || 0) || (b.wins || 0) - (a.wins || 0) || String(a.name).localeCompare(b.name, 'ko'));
  let rank = 0, prev = null;
  list.forEach((s, i) => { if (s.points !== prev) { rank = i + 1; prev = s.points; } s.rank = rank; });
  // 시상대 (1~3등)
  const podium = [list[1], list[0], list[2]];
  const look = [['sky', 'wink', 'silver'], ['lemon', 'cool', 'gold'], ['wood', 'happy', 'bronze']];
  $('#podium').innerHTML = list.length ? podium.map((s, k) => s ? `
    <div class="pod pod-${look[k][2]}">
      ${buddy(look[k][0], look[k][1], k === 1 ? 84 : 70)}
      <div class="pod-name">${esc(s.name)}</div>
      <div class="pod-pts">${s.points || 0}점</div>
      <div class="pod-step"><span>${s.rank}</span></div>
    </div>` : '<div class="pod pod-empty"></div>').join('') : '';
  $('#ranking-body').innerHTML = list.map(s => {
    return `<tr class="${s.id === me ? 'me' : ''}"><td class="rank-num">${s.rank}</td><td>${esc(s.name)}</td><td>${studentBadge(s.id, students, true)}</td><td><b>${s.points || 0}</b></td><td>${s.wins || 0}</td><td>${s.draws || 0}</td><td>${s.losses || 0}</td><td>${s.practice || 0}</td></tr>`;
  }).join('');
}

/* ---------- 연습 설정 ---------- */
bindSeg($('#seg-type'), updateSetupHelp);
bindSeg($('#seg-level'), updateSetupHelp);
function updateSetupHelp() {
  const type = segValue($('#seg-type')), lv = LEVELS[segValue($('#seg-level'))];
  const typeText = type === 'views'
    ? '위, 앞, 옆에서 본 모양과 쌓기나무 개수가 주어져요. 세 방향에서 본 모양이 모두 같아지도록 쌓아 보세요. 옆은 <b>오른쪽 옆</b>에서 본 모양이에요.'
    : '1층, 2층, 3층에 놓인 쌓기나무를 위에서 본 모양이 주어져요. 층별 모양을 보고 똑같이 쌓아 보세요.';
  $('#setup-help').innerHTML = `${typeText}<br>난이도 <b>${lv.label}</b>: ${lv.size}×${lv.size} 판, 쌓기나무 ${lv.minB}~${lv.maxB}개, 최대 ${lv.maxH}층`;
}
$('#btn-setup-back').onclick = () => goLobby();
$('#btn-setup-start').onclick = () => startPractice(segValue($('#seg-type')), segValue($('#seg-level')));

/* ---------- 문제 풀기 화면 (공용) ---------- */
function setupPlayScreen() {
  show('play');
  if (!builder) {
    builder = new Builder3D($('#builder'), { size: 3, maxH: 3, onChange: onBuild });
  }
  builder.locked = false;
  builder.eraseMode = false;
  setCountMode(false);
  $('#seg-mode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === 'add'));
  builder.clear();
  builder.look('default');
  $('#feedback').textContent = '';
  $('#feedback').className = 'feedback';
  $('#stage-overlay').hidden = true;
  document.querySelectorAll('.stage-party').forEach(e => e.remove());
  setTimeout(() => builder.resize(), 0);
}
bindSeg($('#seg-mode'), v => { if (builder) builder.eraseMode = v === 'erase'; });
document.querySelectorAll('[data-look]').forEach(b => b.onclick = () => builder && builder.look(b.dataset.look));

function renderNumpad() {
  if (!builder) return;
  const h = builder.heights;
  const pad = $('#numpad');
  const N = builder.size;
  const cell = N <= 3 ? 40 : 27;
  pad.style.gridTemplateColumns = `repeat(${N}, ${cell}px)`;
  pad.style.setProperty('--cell', cell + 'px');
  if (pad.children.length !== N * N) {
    pad.innerHTML = '';
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      const b = document.createElement('button');
      b.dataset.x = x; b.dataset.z = z;
      b.addEventListener('click', () => { if (!builder.locked) builder.setCell(x, z, builder.heights[z][x] + 1); });
      b.addEventListener('contextmenu', e => { e.preventDefault(); if (!builder.locked) builder.setCell(x, z, builder.heights[z][x] - 1); });
      pad.appendChild(b);
    }
  }
  [...pad.children].forEach(b => {
    const v = h[+b.dataset.z][+b.dataset.x];
    b.textContent = v || '';
    b.classList.toggle('on', v > 0);
  });
}

function onBuild(h) {
  renderNumpad();
  const n = countBlocks(h);
  $('#used-count').textContent = n;
  if (play && play.mode === 'battle' && play.match?.mode !== 'count') sendProgress(n);
}

function renderProblem(puzzle) {
  if (puzzle.type === 'layers') {
    $('#problem-q').innerHTML = `층별로 나타낸 모양을 보고 똑같이 쌓아 보세요.<div class="q-note">각 층을 위에서 본 모양이에요. (그림의 아래쪽이 앞)</div>`;
    $('#problem-views').innerHTML = layersHtml(puzzle.heights);
    $('#need-count').textContent = '개';
  } else {
    $('#problem-q').innerHTML = `쌓기나무 <b>${puzzle.count}개</b>로 위, 앞, 옆에서 본 모양이 아래와 같도록 쌓아 보세요.`;
    $('#problem-views').innerHTML = viewsHtml(puzzle.heights);
    $('#need-count').textContent = ` / ${puzzle.count}개`;
  }
}

// 정답일 때 3D 판 위에 잠깐 꽃가루
function celebrate() {
  const st = $('.stage');
  const el = document.createElement('div');
  el.className = 'stage-party';
  el.innerHTML = confetti(36) + `<div class="party-buddy">${buddy('lemon', 'happy', 90)}<b>정답!</b></div>`;
  st.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function setFeedback(text, kind = '') {
  $('#feedback').innerHTML = text;
  $('#feedback').className = 'feedback ' + kind;
}

/* ---------- 연습 모드 ---------- */
function startPractice(type, level) {
  play = { mode: 'practice', type, level, puzzle: null, wrongs: 0, solved: 0, done: false };
  setupPlayScreen();
  newPracticePuzzle();
}

function renderPracticeHead() {
  $('#play-head').innerHTML = `<div class="practice-head">
      <span class="chip">${play.type === 'views' ? '위·앞·옆에서 본 모양' : '층별로 나타낸 모양'}</span>
      <span class="chip">${LEVELS[play.level].label}</span>
      <span>이번 연습에서 맞힌 문제 <b>${play.solved}</b>개</span>
    </div>
    <button class="btn" id="btn-practice-exit">그만하기</button>`;
  $('#btn-practice-exit').onclick = () => { play = null; goLobby(); };
}

function newPracticePuzzle() {
  document.querySelectorAll('.stage-party').forEach(e => e.remove());
  play.puzzle = generatePuzzle(play.level, Math.random, play.type);
  play.wrongs = 0;
  play.done = false;
  builder.locked = false;
  builder.setSize(play.puzzle.size);
  builder.clear();
  builder.look('default');
  renderPracticeHead();
  renderProblem(play.puzzle);
  setFeedback('');
  renderPracticeButtons();
}

function renderPracticeButtons() {
  const showAns = play.wrongs >= 2 && !play.done;
  $('#foot-btns').innerHTML = `
    <button class="btn" id="b-clear">모두 지우기</button>
    ${showAns ? '<button class="btn orange" id="b-answer">정답 보기</button>' : ''}
    ${play.done ? '<button class="btn primary big" id="b-next">다음 문제</button>'
                : '<button class="btn primary big" id="b-submit">정답 확인</button><button class="btn" id="b-skip">다른 문제</button>'}`;
  $('#b-clear').onclick = () => { if (!builder.locked) builder.clear(); };
  if ($('#b-submit')) $('#b-submit').onclick = submitPractice;
  if ($('#b-skip')) $('#b-skip').onclick = newPracticePuzzle;
  if ($('#b-next')) $('#b-next').onclick = newPracticePuzzle;
  if ($('#b-answer')) $('#b-answer').onclick = showAnswer;
}

function wrongReason(puzzle, built, res) {
  const msgs = [];
  if (puzzle.type === 'layers') {
    const a = getLayers(puzzle.heights), b = countBlocks(built) ? getLayers(built) : [];
    for (let k = 0; k < Math.max(a.length, b.length); k++) {
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) { msgs.push(`${k + 1}층 모양이 달라요.`); break; }
    }
    return msgs.join(' ') || '모양을 다시 살펴보세요.';
  }
  const d = res.detail;
  const parts = [];
  if (!d.top) parts.push('위');
  if (!d.front) parts.push('앞');
  if (!d.side) parts.push('옆');
  if (parts.length) msgs.push(`${parts.join(', ')}에서 본 모양이 달라요.`);
  if (!res.countOk) msgs.push(`지금 ${res.n}개예요. ${puzzle.count}개로 쌓아야 해요.`);
  return msgs.join(' ');
}

async function submitPractice() {
  const res = checkAnswer(play.puzzle, builder.heights);
  if (res.n === 0) { setFeedback('먼저 쌓기나무를 쌓아 보세요.', 'bad'); return; }
  if (res.ok) {
    play.done = true;
    play.solved++;
    builder.locked = true;
    const extra = play.puzzle.type === 'layers' ? ` 쌓기나무는 모두 ${play.puzzle.count}개예요.` : '';
    setFeedback('정답이에요! 잘했어요.' + extra, 'good');
    celebrate();
    renderPracticeHead();
    renderPracticeButtons();
    db.transaction(`students/${me}/practice`, v => (v || 0) + 1).catch(console.error);
  } else {
    play.wrongs++;
    setFeedback(wrongReason(play.puzzle, builder.heights, res), 'bad');
    renderPracticeButtons();
  }
}

async function showAnswer() {
  const many = play.puzzle.type === 'views' ? '<p class="muted" style="font-size:14px">정답은 여러 가지일 수 있어요. 아래는 그중 하나예요.</p>' : '';
  const go = await modal(`<h2 style="font-size:22px">정답 예시</h2>${many}
    <p>위에서 본 모양의 각 칸에 쌓인 개수예요. (아래쪽이 앞)</p>
    <div class="solution">${numbersHtml(play.puzzle.heights)}</div>`,
    [{ label: '닫기', value: false }, { label: '정답 모양 쌓아 보기', cls: 'primary', value: true }]);
  if (go) {
    builder.setHeights(play.puzzle.heights);
    play.done = true;
    builder.locked = true;
    setFeedback('정답 모양을 여러 방향으로 돌려 보세요.', '');
    renderPracticeButtons();
  }
}

/* ---------- 대전: 상대 찾기 ---------- */
async function startQueue(mode = 'build') {
  show('queue');
  const myJoin = db.now();
  const myTier = matchTier(me, students);
  let done = false, added = false, takenAt = 0;
  $('#queue-sec').textContent = '0';
  $('#queue-title').textContent = `${MODE_NAME[mode]} 상대를 찾고 있어요`;

  const finish = () => {
    done = true;
    clearInterval(timer); clearInterval(clock);
    unsubFor(); unsubQ();
    db.cancelDisconnect('queue/' + me).catch(() => {});
  };
  leaveHooks.push(() => { if (!done) { finish(); removeMeFromQueue(); } });

  await db.onDisconnectRemove('queue/' + me);
  const unsubQ = db.on('queue', q => {
    const n = Object.entries(q || {}).filter(([id, e]) => id !== me && (e?.mode || 'build') === mode).length;
    $('#queue-count').textContent = n ? `지금 기다리는 친구 ${n}명` : '지금 기다리는 친구가 없어요. 친구가 대전하기를 누르면 바로 시작돼요.';
  });
  const unsubFor = db.on('matchFor/' + me, async mid => {
    if (!mid || done) return;
    finish();
    await db.remove('matchFor/' + me);
    removeMeFromQueue();
    enterMatch(mid);
  });

  const tick = async () => {
    if (done) return;
    let matched = null, taken = false;
    const res = await db.transaction('queue', q => {
      matched = null; taken = false;
      q = q || {};
      const now = db.now();
      if (added && !q[me]) {
        // 다른 친구가 나를 데려감 → 대전 연결을 기다림
        if (!takenAt) takenAt = now;
        if (now - takenAt < 7000) { taken = true; return; }
      }
      for (const [id, e] of Object.entries(q)) {
        if (id !== me && (!e || now - (e.seen || 0) > 12000)) delete q[id];
      }
      const wait = now - myJoin;
      let best = null;
      for (const [id, e] of Object.entries(q)) {
        if (id === me) continue;
        if ((e.mode || 'build') !== mode) continue; // 같은 대전 종류끼리만
        const w = Math.max(wait, now - (e.joinedAt || now));
        let allow = w >= 20000 ? 99 : w >= 10000 ? 1 : 0;
        // 마스터는 1명뿐이라 기다리지 않고 바로 다이아와 연결
        if (myTier === MASTER || (e.tier ?? 0) === MASTER) allow = Math.max(allow, 1);
        // 배치고사 중인 학생은 누구와도 바로 연결
        const diff = (myTier < 0 || (e.tier ?? 0) < 0) ? 0 : Math.abs((e.tier ?? 0) - myTier);
        if (diff > allow) continue;
        if (!best || diff < best.diff || (diff === best.diff && e.joinedAt < best.e.joinedAt)) best = { id, e, diff };
      }
      if (best) { delete q[best.id]; delete q[me]; matched = best; }
      else q[me] = { name: myData().name || '', tier: myTier, joinedAt: myJoin, seen: now, mode };
      return q;
    });
    if (done) return;
    if (taken) return;
    takenAt = 0;
    if (res.committed && matched) {
      finish();
      const mid = await createMatch(matched, myTier, mode);
      enterMatch(mid);
    } else if (res.committed) {
      added = true;
    }
  };
  const timer = setInterval(tick, 2500);
  const clock = setInterval(() => {
    const sec = Math.floor((db.now() - myJoin) / 1000);
    $('#queue-sec').textContent = sec;
    $('#queue-sub').textContent = sec >= 20 ? '모든 친구 중에서 찾는 중'
      : myTier === MASTER ? '다이아 친구를 찾는 중'
      : myTier < 0 ? '기다리는 친구를 찾는 중 (배치고사)'
      : sec >= 10 ? '비슷한 티어 친구까지 찾는 중' : '같은 티어 친구를 찾는 중';
  }, 500);
  tick();

  $('#btn-queue-cancel').onclick = () => { finish(); removeMeFromQueue(); goLobby(); };
}

function removeMeFromQueue() {
  return db.transaction('queue', q => {
    if (!q || !q[me]) return q;
    delete q[me];
    return q;
  }).catch(() => {});
}

async function createMatch(opp, myTier, mode = 'build') {
  const mid = db.newKey();
  const now = db.now();
  const ot = opp.e.tier ?? 0;
  // 둘 다 배치 완료면 낮은 티어 기준, 한 명만 배치 완료면 그 학생 티어 기준, 둘 다 배치고사면 쉬움
  const lvIdx = myTier >= 0 && ot >= 0 ? Math.min(myTier, ot) : Math.max(myTier, ot, 0);
  const level = TIERS[lvIdx].level;
  const match = {
    p1: me, p2: opp.id,
    names: { [me]: myData().name || '', [opp.id]: opp.e.name || '' },
    tiers: { [me]: myTier, [opp.id]: ot },
    seed: Math.floor(Math.random() * 1e9),
    level,
    mode,
    createdAt: now,
    round: 1,
    roundStart: now + 5000,
    wins: { [me]: 0, [opp.id]: 0 },
    state: 'playing',
  };
  await db.set('matches/' + mid, match);
  await db.set('matchFor/' + opp.id, mid);
  return mid;
}

/* ---------- 대전: 경기 ---------- */
let progressTimer = null;
function sendProgress(n) {
  if (!play || play.mode !== 'battle') return;
  play.pendingProgress = n;
  if (progressTimer) return;
  progressTimer = setTimeout(() => {
    progressTimer = null;
    // 대전 기록(matches)과 다른 곳에 저장: 같은 곳에 쓰면 Firebase가 진행 중인 승패 저장을 취소함
    if (play && play.mode === 'battle') db.set(`progress/${play.mid}/${me}`, play.pendingProgress).catch(() => {});
  }, 500);
}

async function enterMatch(mid) {
  play = { mode: 'battle', mid, round: 0, puzzle: null, cooldownUntil: 0, match: null, ended: false, enteredAt: db.now(), countDone: false };
  setupPlayScreen();
  $('#problem-q').innerHTML = '';
  $('#problem-views').innerHTML = '';
  $('#play-head').innerHTML = '';
  builder.locked = true;
  await db.set(`matches/${mid}/ready/${me}`, true);
  await db.onDisconnectSet(`matches/${mid}/left/${me}`, true);

  const unsub = db.on('matches/' + mid, m => onMatch(m));
  const unsubP = db.on('progress/' + mid, v => { if (play && play.mid === mid) { play.progress = v || {}; if (play.match) updateOppProgress(play.match); } });
  const iv = setInterval(battleTick, 250);
  leaveHooks.push(() => {
    unsub(); unsubP(); clearInterval(iv);
    db.cancelDisconnect(`matches/${mid}/left/${me}`).catch(() => {});
  });
  renderBattleButtons();
}

const oppOf = m => (m.p1 === me ? m.p2 : m.p1);

function renderBattleHead(m) {
  const opp = oppOf(m);
  const tb = id => tierBadge(m.tiers?.[id] ?? 0, true);
  $('#play-head').innerHTML = `
    <div class="vs">
      <div class="vs-side"><span class="vs-name">${esc(m.names?.[me])}</span>${tb(me)}</div>
      <div class="vs-mid"><div class="vs-round">${MODE_NAME[m.mode || 'build']} · 먼저 맞히면 승리</div><div class="vs-timer" id="vs-timer">${fmtTime(ROUND_TIME)}</div></div>
      <div class="vs-side right">${tb(opp)}<span class="vs-name">${esc(m.names?.[opp])}</span></div>
    </div>
    <div class="opp-progress" id="opp-progress"></div>
    <button class="btn danger" id="btn-forfeit">기권</button>`;
  $('#btn-forfeit').onclick = forfeit;
  updateOppProgress(m);
}

function updateOppProgress(m) {
  const el = $('#opp-progress');
  if (!el) return;
  const n = play?.progress?.[oppOf(m)];
  if (m.mode === 'count') el.textContent = n ? `상대: ${n}번 제출함` : '';
  else el.textContent = n != null ? `상대: 쌓기나무 ${n}개 쌓는 중` : '';
}

function renderBattleButtons(mode = 'build') {
  if (mode === 'count') {
    $('#foot-btns').innerHTML = `
      <label class="answer-box">답 <input id="count-answer" type="number" inputmode="numeric" min="1" max="99" autocomplete="off"> 개</label>
      <button class="btn primary big" id="b-submit">제출하기</button>`;
    $('#count-answer').onkeydown = e => { if (e.key === 'Enter') submitBattle(); };
  } else {
    $('#foot-btns').innerHTML = `
      <button class="btn" id="b-clear">모두 지우기</button>
      <button class="btn primary big" id="b-submit">제출하기</button>`;
    $('#b-clear').onclick = () => { if (!builder.locked) builder.clear(); };
  }
  $('#b-submit').onclick = submitBattle;
}

function onMatch(m) {
  if (!play || play.mode !== 'battle') return;
  if (!m) return;
  const prev = play.match;
  play.match = m;

  if (m.state === 'aborted') return endBattle(m);
  if (m.state === 'done') { renderBattleHead(m); return endBattle(m); }

  const opp = oppOf(m);
  if (m.left?.[opp]) { finishMatchForfeit(me); return; }

  if (!prev || prev.round !== m.round || JSON.stringify(prev.wins) !== JSON.stringify(m.wins)) renderBattleHead(m);
  else updateOppProgress(m);

  if (m.round !== play.round) {
    play.round = m.round;
    play.puzzle = m.mode === 'count'
      ? generateCountPuzzle(m.level, makeRng(m.seed + m.round * 7919), columnTopsVisible)
      : generatePuzzle(m.level, makeRng(m.seed + m.round * 7919), 'views');
    play.attempts = 0;
    setCountMode(m.mode === 'count');
    renderBattleButtons(m.mode || 'build');
    play.cooldownUntil = 0;
    play.lastResult = m.round > 1 ? m.roundResult?.['r' + (m.round - 1)] : null;
    builder.setSize(play.puzzle.size);
    builder.clear();
    builder.look('default');
    $('#problem-views').innerHTML = '';
    $('#problem-q').innerHTML = '곧 문제가 나와요!';
    setFeedback('');
    db.set(`progress/${play.mid}/${me}`, 0).catch(() => {});
  }
}

function battleTick() {
  if (!play || play.mode !== 'battle' || play.ended) return;
  const m = play.match;
  if (!m || m.state !== 'playing') return;
  const now = db.now();
  const opp = oppOf(m);

  // 상대가 들어오지 않음
  if (!m.ready?.[opp] && now - m.createdAt > 15000) {
    db.transaction('matches/' + play.mid, x => {
      if (!x) return x;
      if (x.state !== 'playing' || x.ready?.[oppOf(x)]) return;
      x.state = 'aborted';
      return x;
    }).catch(console.error);
    return;
  }

  const ov = $('#stage-overlay');
  if (now < m.roundStart) {
    builder.locked = true;
    const sec = Math.ceil((m.roundStart - now) / 1000);
    let head = '';
    if (play.lastResult) {
      head = play.lastResult === 'draw'
        ? `<div class="ov-title">${m.round - 1}라운드 무승부</div><p class="muted">시간 안에 아무도 맞히지 못했어요.</p>`
        : `<div class="ov-title">${m.round - 1}라운드 승리: ${esc(m.names?.[play.lastResult])}</div>`;
    } else if (!m.ready?.[opp]) {
      head = `<div class="ov-title">상대를 기다리는 중...</div>`;
    }
    ov.innerHTML = `${head}<p>곧 시작해요! 먼저 맞히는 사람이 이겨요</p><div class="big-num">${sec}</div>`;
    ov.hidden = false;
    const sb0 = $('#b-submit');
    if (sb0) { sb0.disabled = true; sb0.textContent = '제출하기'; }
    $('#vs-timer') && ($('#vs-timer').textContent = fmtTime(ROUND_TIME));
    return;
  }

  ov.hidden = true;
  if (play.shownRound !== m.round) {
    play.shownRound = m.round;
    if (m.mode === 'count') {
      builder.setHeights(play.puzzle.heights);
      builder.setFixedView();
      builder.locked = true;
      renderCountProblem(play.puzzle);
      setFeedback('보이지 않는 쌓기나무까지 생각해서 개수를 입력하세요!');
      setTimeout(() => $('#count-answer')?.focus(), 50);
    } else {
      builder.locked = false;
      renderProblem(play.puzzle);
      setFeedback('세 방향에서 본 모양이 같아지도록 쌓고 제출하세요!');
    }
  }

  const left = Math.max(0, ROUND_TIME - (now - m.roundStart));
  const t = $('#vs-timer');
  if (t) {
    const s = Math.ceil(left / 1000);
    t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    t.classList.toggle('hurry', s <= 10);
  }
  if (left <= 0 && play.drawAsked !== m.round) { play.drawAsked = m.round; finishRound(m.round, 'draw'); }

  const sb = $('#b-submit');
  if (sb) {
    const cd = play.cooldownUntil - now;
    sb.disabled = cd > 0;
    sb.textContent = cd > 0 ? `${Math.ceil(cd / 1000)}초 뒤 다시 제출` : '제출하기';
  }
}

// 한 판 승부: 먼저 맞힌 사람이 바로 승리, 시간이 끝나면 무승부
// 저장이 취소되거나 실패하면 잠시 뒤 다시 시도
async function finishRound(r, winner, tries = 0) {
  const mid = play?.mid;
  if (!mid) return;
  let res = null;
  try {
    res = await db.transaction('matches/' + mid, m => {
      if (!m) return m;
      if (m.state !== 'playing' || m.round !== r || m.roundResult?.['r' + r]) return;
      m.roundResult = m.roundResult || {};
      m.roundResult['r' + r] = winner;
      m.wins = m.wins || {};
      if (winner !== 'draw') m.wins[winner] = (m.wins[winner] || 0) + 1;
      m.state = 'done';
      m.winner = winner;
      m.endedAt = db.now();
      return m;
    });
  } catch (e) { console.warn('결과 저장 다시 시도', e); }
  if (res && res.committed) return;
  setTimeout(() => {
    const m = play?.match;
    if (tries < 8 && play && play.mid === mid && m && m.state === 'playing' && !m.roundResult?.['r' + r]) finishRound(r, winner, tries + 1);
  }, 400);
}

function submitBattle() {
  const m = play?.match;
  if (!m || m.state !== 'playing') return;
  const now = db.now();
  if (now < play.cooldownUntil || now < m.roundStart) return;
  if (m.mode === 'count') return submitCount(m, now);
  if (builder.locked) return;
  const res = checkAnswer(play.puzzle, builder.heights);
  if (res.n === 0) { setFeedback('먼저 쌓기나무를 쌓아 보세요.', 'bad'); return; }
  if (res.ok) {
    builder.locked = true;
    setFeedback('정답! 결과를 확인하는 중...', 'good');
    finishRound(play.round, me);
  } else {
    play.cooldownUntil = now + 3000;
    const why = res.countOk ? '모양이 달라요.' : `지금 ${res.n}개예요. ${play.puzzle.count}개로 쌓아야 해요.`;
    setFeedback('아직 아니에요! ' + why, 'bad');
  }
}

function submitCount(m, now) {
  if (play.countDone) return;
  const inp = $('#count-answer');
  const v = parseInt(inp?.value, 10);
  if (!v) { setFeedback('개수를 숫자로 입력하세요.', 'bad'); inp?.focus(); return; }
  play.attempts = (play.attempts || 0) + 1;
  db.set(`progress/${play.mid}/${me}`, play.attempts).catch(() => {});
  if (v === play.puzzle.count) {
    play.countDone = true;
    inp.disabled = true;
    setFeedback('정답! 결과를 확인하는 중...', 'good');
    finishRound(play.round, me);
  } else {
    play.cooldownUntil = now + 3000;
    setFeedback(`${v}개가 아니에요! 3초 뒤에 다시 낼 수 있어요.`, 'bad');
    inp.value = '';
    inp.focus();
  }
}

// 개수 대전 화면으로 바꾸기 (3D 그림 고정, 쌓기 도구 숨김)
function setCountMode(on) {
  $('#scr-play').classList.toggle('count-mode', on);
  builder.frozen = on;
  $('.stage-hint').textContent = on
    ? '이 그림은 돌릴 수 없어요. 뒤에 숨어 있는 쌓기나무도 생각해 보세요.'
    : '클릭: 쌓기 · 오른쪽 클릭: 빼기 · 끌기: 돌려 보기 · 휠: 확대·축소';
  setTimeout(() => builder.resize(), 0);
}

function renderCountProblem(puzzle) {
  $('#problem-q').innerHTML = `쌓기나무로 쌓은 모양과 위에서 본 모양이에요. <b>쌓기나무는 모두 몇 개일까요?</b><div class="q-note">그림에서 보이지 않는 쌓기나무도 있을 수 있어요. 쌓기나무는 공중에 떠 있지 않아요.</div>`;
  $('#problem-views').innerHTML = topViewHtml(puzzle.heights);
}

async function finishMatchForfeit(winner, tries = 0) {
  const mid = play?.mid;
  if (!mid) return;
  let res = null;
  try {
    res = await db.transaction('matches/' + mid, m => {
      if (!m) return m;
      if (m.state !== 'playing') return;
      m.state = 'done';
      m.winner = winner;
      m.forfeit = winner === m.p1 ? m.p2 : m.p1;
      m.endedAt = db.now();
      return m;
    });
  } catch (e) { console.warn('기권 저장 다시 시도', e); }
  if (res && res.committed) return;
  if (tries < 8 && play && play.mid === mid && play.match?.state === 'playing') {
    await new Promise(r => setTimeout(r, 400));
    return finishMatchForfeit(winner, tries + 1);
  }
}

async function forfeit() {
  const ok = await confirmBox('기권하면 이번 대전에서 지게 돼요. 기권할까요?', '기권하기');
  if (!ok || !play?.match) return;
  await finishMatchForfeit(oppOf(play.match));
}

async function applyResult(m, who = me) {
  const r = await db.transaction(`matches/${play.mid}/applied/${who}`, v => (v ? undefined : true));
  if (!r.committed) return null;
  const outcome = m.winner === 'draw' ? 'draw' : m.winner === who ? 'win' : 'lose';
  let before = 0, after = 0, games = 0;
  await db.transaction('students/' + who, s => {
    if (!s) return s;
    before = s.points || 0;
    s.points = Math.max(0, before + POINTS[outcome]);
    after = s.points;
    if (outcome === 'win') s.wins = (s.wins || 0) + 1;
    else if (outcome === 'lose') s.losses = (s.losses || 0) + 1;
    else s.draws = (s.draws || 0) + 1;
    games = gamesOf(s);
    return s;
  });
  return { outcome, before, after, games };
}

async function endBattle(m) {
  if (play.ended) return;
  play.ended = true;
  // 서버에 확정된 결과를 다시 읽어서 그걸로 승패를 정함
  try {
    const fresh = await db.get('matches/' + play.mid);
    if (fresh) m = fresh;
  } catch (e) { console.warn(e); }
  if (m.state !== 'done' && m.state !== 'aborted') { play.ended = false; return; }
  builder.locked = true;
  $('#stage-overlay').hidden = true;
  db.cancelDisconnect(`matches/${play.mid}/left/${me}`).catch(() => {});
  if (m.state === 'aborted') {
    await modal(`${buddy('sky', 'wow', 90)}<h2>대전 취소</h2><p>상대가 들어오지 않아 대전이 취소되었어요.<br>승점은 바뀌지 않아요.</p>`, [{ label: '로비로', cls: 'primary', value: true }]);
    play = null; goLobby(); return;
  }
  const opp = oppOf(m);
  const res = await applyResult(m);
  // 상대가 창을 닫고 나간 경우 상대의 패배도 기록
  if (m.left?.[opp] && m.forfeit === opp) await applyResult(m, opp).catch(() => {});
  let title, line;
  if (m.winner === 'draw') { title = '무승부'; line = '실력이 비슷했어요!'; }
  else if (m.winner === me) { title = '승리!'; line = m.forfeit === opp ? '상대가 기권하거나 나가서 이겼어요.' : `${esc(m.names?.[opp])}에게 이겼어요.`; }
  else { title = '아쉬워요'; line = m.forfeit === me ? '기권해서 졌어요.' : `${esc(m.names?.[opp])}에게 졌어요. 다시 도전해 봐요!`; }
  let pts = '';
  if (res) {
    const diff = res.after - res.before;
    pts = `<div class="result-points ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff > 0 ? '+' : ''}${diff}점</div><p>승점 ${res.before} → <b>${res.after}</b></p>`;
    const t0 = tierOfStudent(me, students, res.before), t1 = tierOfStudent(me, students, res.after);
    if (res.games < PLACEMENT_GAMES) {
      pts += `<p class="placing-note">배치고사 ${res.games}/${PLACEMENT_GAMES} · ${PLACEMENT_GAMES - res.games}판 더 하면 티어가 정해져요!</p>`;
    } else if (res.games === PLACEMENT_GAMES) {
      pts += `<p class="placing-done">배치고사 끝! <b>${TIERS[t1].name}</b> 티어에 배치됐어요 ${tierBadge(t1)}</p>`;
    } else if (t1 > t0) pts += `<p><b>${TIERS[t1].name}</b>(으)로 올라갔어요! ${tierBadge(t1)}</p>`;
    else if (t1 < t0) pts += `<p>${TIERS[t1].name}(으)로 내려갔어요. ${tierBadge(t1)}</p>`;
    else pts += `<p>지금 티어: ${tierBadge(t1, true)}</p>`;
  }
  const face = m.winner === 'draw' ? buddy('sky', 'wink', 100) : m.winner === me ? buddy('lemon', 'cool', 110) : buddy('pink', 'sad', 100);
  const party = m.winner === me ? confetti(50) : '';
  const ansLine = m.mode === 'count' && play.puzzle ? `<p class="muted">정답: 쌓기나무 ${play.puzzle.count}개</p>` : '';
  const again = await modal(`${party}${face}<h2>${title}</h2><p>${line}</p>${ansLine}${pts}`,
    [{ label: '로비로', value: false }, { label: '한 번 더 대전', cls: 'primary', value: true }]);
  const lastMode = m.mode || 'build';
  play = null;
  if (again) startQueue(lastMode); else goLobby();
}

/* ---------- 선생님 화면 ---------- */
$('#btn-teacher').onclick = () => goTeacher();
$('#btn-teacher-out').onclick = () => { teacherOk = false; if (me) goLobby(); else goLogin(); };

async function goTeacher() {
  show('teacher');
  $('#teacher-main').hidden = !teacherOk;
  if (teacherOk) { $('#teacher-gate').innerHTML = ''; renderTeacher(); return; }
  const hash = await db.get('config/teacherHash');
  const gate = $('#teacher-gate');
  if (!hash) {
    gate.innerHTML = `<div class="gate"><p><b>처음 사용하시네요.</b> 선생님 비밀번호를 정해 주세요.</p>
      <input type="password" id="g-pw1" placeholder="비밀번호 (4자 이상)"><input type="password" id="g-pw2" placeholder="한 번 더 입력">
      <button class="btn primary" id="g-ok">정하기</button><span class="msg bad" id="g-msg"></span></div>`;
    $('#g-ok').onclick = async () => {
      const a = $('#g-pw1').value, b = $('#g-pw2').value;
      if (a.length < 4) { $('#g-msg').textContent = '4자 이상으로 정해 주세요.'; return; }
      if (a !== b) { $('#g-msg').textContent = '두 비밀번호가 달라요.'; return; }
      await db.set('config/teacherHash', await sha256('teacher:' + a));
      teacherOk = true; goTeacher();
    };
  } else {
    gate.innerHTML = `<div class="gate"><p>선생님 비밀번호를 입력해 주세요.</p>
      <input type="password" id="g-pw" placeholder="비밀번호"><button class="btn primary" id="g-ok">들어가기</button><span class="msg bad" id="g-msg"></span></div>`;
    const go = async () => {
      if ((await sha256('teacher:' + $('#g-pw').value)) === hash) { teacherOk = true; goTeacher(); }
      else $('#g-msg').textContent = '비밀번호가 맞지 않아요.';
    };
    $('#g-ok').onclick = go;
    $('#g-pw').onkeydown = e => { if (e.key === 'Enter') go(); };
    $('#g-pw').focus();
  }
}

let editingId = null;
function renderTeacher() {
  const list = sortedStudents();
  $('#t-students').innerHTML = list.length ? list.map(s => {
    if (s.id === editingId) {
      return `<tr><td><input id="e-num" type="number" value="${s.num || ''}" style="width:60px"></td>
        <td><input id="e-name" value="${esc(s.name)}"></td>
        <td><input id="e-lid" value="${esc(s.loginId || '')}" placeholder="아이디" autocapitalize="off"></td>
        <td>${studentBadge(s.id, students, true)}</td>
        <td><input id="e-points" type="number" value="${s.points || 0}" style="width:70px"></td>
        <td colspan="2"><input id="e-pin" maxlength="12" placeholder="새 비밀번호(바꿀 때만)" style="width:150px"></td>
        <td><button class="btn small primary" id="e-save">저장</button> <button class="btn small" id="e-cancel">취소</button></td></tr>`;
    }
    const lidCell = s.loginId ? `${esc(s.loginId)} <button class="btn small" data-reset="${s.id}" title="아이디·비밀번호를 지우고 학생이 다시 만들게 함">초기화</button>` : '<span class="no-acc">아직 안 만듦</span>';
    return `<tr><td>${s.num || ''}</td><td><b>${esc(s.name)}</b></td><td>${lidCell}</td><td>${studentBadge(s.id, students, true)}</td><td>${s.points || 0}</td>
      <td>${s.wins || 0} / ${s.draws || 0} / ${s.losses || 0}</td><td>${s.practice || 0}</td>
      <td><button class="btn small" data-edit="${s.id}">수정</button> <button class="btn small danger" data-del="${s.id}">삭제</button></td></tr>`;
  }).join('') : `<tr><td colspan="8" class="muted">아직 학생이 없어요. 아래에서 추가해 주세요.</td></tr>`;

  $('#t-students').querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { editingId = b.dataset.edit; renderTeacher(); });
  $('#t-students').querySelectorAll('[data-reset]').forEach(b => b.onclick = async () => {
    const st = students[b.dataset.reset];
    if (!(await confirmBox(`${esc(st.name)} 학생의 아이디와 비밀번호를 지울까요?<br>승점과 기록은 그대로 남고, 학생이 '처음 왔어요'에서 다시 만들면 돼요.`, '초기화'))) return;
    await db.update('students/' + b.dataset.reset, { loginId: null, pinHash: null });
    toast('초기화했어요.');
  });
  $('#t-students').querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    const s = students[b.dataset.del];
    if (await confirmBox(`${esc(s.name)} 학생을 명단에서 삭제할까요? 기록도 함께 지워져요.`, '삭제')) await db.remove('students/' + b.dataset.del);
  });
  if (editingId && $('#e-save')) {
    $('#e-cancel').onclick = () => { editingId = null; renderTeacher(); };
    $('#e-save').onclick = async () => {
      const id = editingId;
      const upd = {
        name: $('#e-name').value.trim() || students[id].name,
        num: parseInt($('#e-num').value, 10) || null,
        points: Math.max(0, parseInt($('#e-points').value, 10) || 0),
      };
      const lid = normId($('#e-lid').value);
      if (lid && !ID_RE.test(lid)) { toast('아이디는 영어·숫자 2~20자로 입력해 주세요.'); return; }
      if (Object.entries(students).some(([k, o]) => k !== id && normId(o.loginId) === lid)) { toast('다른 학생이 이미 쓰는 아이디예요.'); return; }
      upd.loginId = lid || null;
      const pin = $('#e-pin').value.trim();
      if (lid && !pin && !students[id].pinHash) { toast('새 아이디에는 비밀번호도 함께 정해 주세요.'); return; }
      if (pin) {
        if (!PW_RE.test(pin)) { toast('비밀번호는 띄어쓰기 없이 4~12자로 입력해 주세요.'); return; }
        upd.pinHash = await sha256(id + ':' + pin);
      }
      editingId = null;
      await db.update('students/' + id, upd);
      toast('저장했어요.');
    };
  }
  loadMatches();
}

$('#t-add-btn').onclick = async () => {
  const lines = $('#t-add-text').value.split('\n').map(l => l.trim()).filter(Boolean);
  const bad = [];
  let num = Math.max(0, ...Object.values(students).map(s => s.num || 0));
  const used = new Set(Object.values(students).map(s => normId(s.loginId)).filter(Boolean));
  const upd = {};
  for (const line of lines) {
    // 이름 아이디 비밀번호 (이름에 띄어쓰기가 있어도 마지막 두 칸을 아이디·비밀번호로 봄)
    const parts = line.split(/[\s,]+/);
    // 이름만 쓴 줄: 학생이 '처음 왔어요'에서 직접 계정을 만듦
    const withAccount = parts.length >= 3 && ID_RE.test(normId(parts[parts.length - 2]));
    if (!withAccount) {
      const id = db.newKey();
      upd[id] = { name: line, num: ++num, points: 0, wins: 0, losses: 0, draws: 0, practice: 0 };
      continue;
    }
    const pw = parts.pop(), lid = normId(parts.pop()), name = parts.join(' ');
    if (!ID_RE.test(lid)) { bad.push([line, '아이디는 영어·숫자 2~20자']); continue; }
    if (!PW_RE.test(pw)) { bad.push([line, '비밀번호는 띄어쓰기 없이 4~12자']); continue; }
    if (used.has(lid)) { bad.push([line, '이미 있는 아이디']); continue; }
    used.add(lid);
    const id = db.newKey();
    upd[id] = { name, loginId: lid, num: ++num, pinHash: await sha256(id + ':' + pw), points: 0, wins: 0, losses: 0, draws: 0, practice: 0 };
  }
  const n = Object.keys(upd).length;
  if (n) await db.update('students', upd);
  $('#t-add-text').value = bad.map(b => b[0]).join('\n');
  $('#t-add-msg').className = 'msg ' + (bad.length ? 'bad' : 'good');
  $('#t-add-msg').innerHTML = `${n}명 추가했어요.` + (bad.length ? `<br>고쳐야 할 줄이 칸에 남아 있어요: ` + bad.map(b => `<b>${esc(b[0].split(/\s+/)[0])}</b>(${b[1]})`).join(', ') : '');
};

$('#t-reset-points').onclick = async () => {
  if (!(await confirmBox('모든 학생의 승점, 승·무·패, 연습 정답 수를 0으로 되돌릴까요? 되돌릴 수 없어요.', '초기화'))) return;
  const upd = {};
  for (const id of Object.keys(students)) Object.assign(upd, { [`${id}/points`]: 0, [`${id}/wins`]: 0, [`${id}/losses`]: 0, [`${id}/draws`]: 0, [`${id}/practice`]: 0 });
  await db.update('students', upd);
  toast('초기화했어요.');
};

$('#t-clean').onclick = async () => {
  const all = (await db.get('matches')) || {};
  const cut = db.now() - 6 * 3600 * 1000;
  const upd = {};
  let n = 0;
  for (const [id, m] of Object.entries(all)) if (!m || (m.createdAt || 0) < cut) { upd[id] = null; n++; }
  if (n) await db.update('matches', upd);
  await db.remove('queue');
  await db.remove('matchFor');
  await db.remove('progress');
  toast(`6시간이 지난 대전 기록 ${n}개를 정리했어요.`);
  loadMatches();
};

$('#t-change-pw').onclick = async () => {
  const pw = await modal(`<p>새 선생님 비밀번호</p><input type="password" id="np" style="width:100%;font-size:17px;padding:10px;border:1px solid #dfe6ef;border-radius:10px">`,
    [{ label: '취소', value: null }, { label: '바꾸기', cls: 'primary', value: 'ok' }]);
  if (pw !== 'ok') return;
  const v = document.getElementById('np').value;
  if (v.length < 4) { toast('4자 이상으로 정해 주세요.'); return; }
  await db.set('config/teacherHash', await sha256('teacher:' + v));
  toast('비밀번호를 바꿨어요.');
};

async function loadMatches() {
  const all = (await db.get('matches')) || {};
  const list = Object.values(all).filter(m => m && m.p1).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 15);
  const name = (m, id) => esc(m.names?.[id] || students[id]?.name || '?');
  $('#t-matches').innerHTML = list.length ? list.map(m => {
    const t = new Date(m.createdAt);
    const time = `${t.getMonth() + 1}/${t.getDate()} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
    let r = '진행 중';
    if (m.state === 'aborted') r = '취소';
    else if (m.state === 'done') r = m.winner === 'draw' ? '무승부' : `${name(m, m.winner)} 승 (${m.wins?.[m.p1] || 0}:${m.wins?.[m.p2] || 0})${m.forfeit ? ' · 기권' : ''}`;
    return `<tr><td>${time}</td><td><span class="chip">${MODE_NAME[m.mode || 'build']}</span> ${name(m, m.p1)} vs ${name(m, m.p2)}</td><td>${r}</td></tr>`;
  }).join('') : `<tr><td colspan="3" class="muted">아직 대전 기록이 없어요.</td></tr>`;
}

window.addEventListener('beforeunload', e => {
  if (current === 'play' && play?.mode === 'battle' && !play.ended) { e.preventDefault(); e.returnValue = ''; }
});

boot();
