// 화면을 꾸미는 그림들 (모두 직접 그린 SVG)

const PALETTE = {
  wood:   ['#ffe2a8', '#f5bf6a', '#e09a3a', '#8a5a1f'],
  sky:    ['#d4ecff', '#8fcaf5', '#5aa9e6', '#2c6ea8'],
  mint:   ['#d6f5df', '#93dba8', '#5fbf7e', '#2f7f4a'],
  pink:   ['#ffe0ea', '#ffadc5', '#f07fa2', '#a8455f'],
  lemon:  ['#fff6c4', '#ffe073', '#f2c230', '#9a7a10'],
  violet: ['#ece3ff', '#c3adf5', '#9a7ee0', '#5b45a0'],
};

let uid = 0;

// 쌓기나무 친구 (얼굴이 있는 정육면체)
// face: happy | wow | sad | wink | cool
export function buddy(color = 'wood', face = 'happy', size = 80) {
  const [top, left, right, line] = PALETTE[color] || PALETTE.wood;
  const eyes = {
    happy: `<circle cx="30" cy="40" r="9" fill="#3a2a1a"/><circle cx="70" cy="40" r="9" fill="#3a2a1a"/><circle cx="33" cy="37" r="3.2" fill="#fff"/><circle cx="73" cy="37" r="3.2" fill="#fff"/>`,
    wow:   `<circle cx="30" cy="38" r="11" fill="#fff" stroke="#3a2a1a" stroke-width="4"/><circle cx="70" cy="38" r="11" fill="#fff" stroke="#3a2a1a" stroke-width="4"/><circle cx="31" cy="40" r="5.5" fill="#3a2a1a"/><circle cx="71" cy="40" r="5.5" fill="#3a2a1a"/>`,
    sad:   `<path d="M20 42 q10 -9 20 0" stroke="#3a2a1a" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M60 42 q10 -9 20 0" stroke="#3a2a1a" stroke-width="6" fill="none" stroke-linecap="round"/><ellipse cx="24" cy="54" rx="3.5" ry="5" fill="#7cc4f2"/>`,
    wink:  `<circle cx="30" cy="40" r="9" fill="#3a2a1a"/><circle cx="33" cy="37" r="3.2" fill="#fff"/><path d="M60 42 q10 -10 20 0" stroke="#3a2a1a" stroke-width="6" fill="none" stroke-linecap="round"/>`,
    cool:  `<rect x="14" y="30" width="32" height="18" rx="7" fill="#2b2b3a"/><rect x="54" y="30" width="32" height="18" rx="7" fill="#2b2b3a"/><rect x="44" y="35" width="12" height="5" fill="#2b2b3a"/><rect x="18" y="33" width="9" height="4" rx="2" fill="#fff" opacity=".6"/>`,
  }[face];
  const mouth = {
    happy: `<path d="M36 58 q14 16 28 0 z" stroke="#3a2a1a" stroke-width="5" fill="#ff8a8a" stroke-linejoin="round"/>`,
    wow:   `<ellipse cx="50" cy="66" rx="8" ry="10" fill="#3a2a1a"/>`,
    sad:   `<path d="M36 70 q14 -12 28 0" stroke="#3a2a1a" stroke-width="6" fill="none" stroke-linecap="round"/>`,
    wink:  `<path d="M36 58 q14 16 28 0 z" stroke="#3a2a1a" stroke-width="5" fill="#ff8a8a" stroke-linejoin="round"/>`,
    cool:  `<path d="M38 62 q12 10 26 -2" stroke="#3a2a1a" stroke-width="6" fill="none" stroke-linecap="round"/>`,
  }[face];
  return `<svg class="buddy" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
    <ellipse cx="50" cy="95" rx="34" ry="5" fill="rgba(40,60,90,.15)"/>
    <polygon points="50,6 92,27 50,48 8,27" fill="${top}" stroke="${line}" stroke-width="2.5" stroke-linejoin="round"/>
    <polygon points="8,27 50,48 50,92 8,71" fill="${left}" stroke="${line}" stroke-width="2.5" stroke-linejoin="round"/>
    <polygon points="92,27 50,48 50,92 92,71" fill="${right}" stroke="${line}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M20 26 L50 11" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".7"/>
    <g transform="matrix(0.42 0.21 0 0.44 8 27)">
      ${eyes}${mouth}
      <ellipse cx="14" cy="58" rx="9" ry="6" fill="#ff9aa8" opacity=".8"/>
      <ellipse cx="86" cy="58" rx="9" ry="6" fill="#ff9aa8" opacity=".8"/>
    </g>
  </svg>`;
}

// 쌓기나무 친구들이 쌓여 있는 그림
export function buddyStack(size = 220) {
  const s = size / 220;
  const at = (x, y, color, face, z = 90) => `<div class="stack-item" style="left:${x * s}px;top:${y * s}px">${buddy(color, face, z * s)}</div>`;
  return `<div class="buddy-stack" style="width:${size}px;height:${size * 0.86}px">
    ${at(20, 90, 'sky', 'happy')}
    ${at(110, 90, 'mint', 'wink')}
    ${at(65, 18, 'wood', 'cool')}
  </div>`;
}

// 티어 아이콘 (방패 모양 배지)
// 브론즈, 실버, 골드, 다이아, 마스터
const TIER_COLORS = [
  ['#f3c69b', '#b8783f'], ['#e4ebf2', '#7d8a99'], ['#ffe27a', '#c99a06'],
  ['#b9d6ff', '#3b7be0'], ['#e7c4fb', '#a347d1'],
];
export function tierIcon(i = 0, size = 26) {
  const [fill, line] = TIER_COLORS[i] || TIER_COLORS[0];
  const id = 'tg' + (uid++);
  const gem = i >= 3
    ? `<polygon points="20,12 27,19 20,30 13,19" fill="#fff" opacity=".9"/>`
    : i >= 2 ? `<polygon points="20,11 23,18 30,18 24.5,22.5 26.5,30 20,25.5 13.5,30 15.5,22.5 10,18 17,18" fill="#fff" opacity=".9"/>`
      : `<circle cx="20" cy="20" r="6" fill="#fff" opacity=".85"/>`;
  return `<svg class="tier-icon" width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <path d="M20 3 L35 9 V20 C35 29 28 35 20 38 C12 35 5 29 5 20 V9 Z" fill="${fill}" stroke="${line}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M20 6 L32 11 V19 C32 21 31 23 30 24 L10 13 V11 Z" fill="url(#${id})"/>
    ${gem}
    ${i === 4 ? '<path d="M11 5 L15 9 L20 3 L25 9 L29 5 L28 12 H12 Z" fill="#ffd54a" stroke="#b08400" stroke-width="1.5" stroke-linejoin="round"/>' : ''}
  </svg>`;
}

// 메뉴 그림
export const menuArt = {
  practice: () => `<svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
    <rect x="6" y="40" width="52" height="8" rx="4" fill="#c9e7ff"/>
    <g transform="translate(8 20) scale(.24)">${cubePath('#bfe0ff', '#7cc4f2', '#4da3e0', '#245c99')}</g>
    <g transform="translate(30 20) scale(.24)">${cubePath('#d6f5df', '#93dba8', '#5fbf7e', '#2f7f4a')}</g>
    <g transform="translate(19 2) scale(.24)">${cubePath('#ffe2a8', '#f5bf6a', '#e09a3a', '#8a5a1f')}</g>
    <path d="M50 8 l2 4 4 1 -4 2 -2 4 -2 -4 -4 -2 4 -1z" fill="#ffd54a"/>
  </svg>`,
  battle: () => `<svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
    <g transform="translate(2 22) scale(.26)">${cubePath('#bfe0ff', '#7cc4f2', '#4da3e0', '#245c99')}</g>
    <g transform="translate(36 22) scale(.26)">${cubePath('#ffe0ea', '#ffadc5', '#f07fa2', '#a8455f')}</g>
    <path d="M32 6 l4 9 9 1 -7 6 2 9 -8 -5 -8 5 2 -9 -7 -6 9 -1z" fill="#ffcf3f" stroke="#c48a00" stroke-width="1.5" stroke-linejoin="round"/>
  </svg>`,
  ranking: () => `<svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
    <rect x="6" y="34" width="16" height="22" rx="3" fill="#dfe7f0" stroke="#7d8a99" stroke-width="2"/>
    <rect x="24" y="24" width="16" height="32" rx="3" fill="#ffe27a" stroke="#c99a06" stroke-width="2"/>
    <rect x="42" y="40" width="16" height="16" rx="3" fill="#f3c69b" stroke="#b8783f" stroke-width="2"/>
    <path d="M26 8 l3 5 3 -6 3 6 3 -5 -1 9 h-10z" fill="#ffd54a" stroke="#b08400" stroke-width="1.5" stroke-linejoin="round"/>
    <text x="32" y="45" text-anchor="middle" font-size="13" font-weight="900" fill="#8a6a00">1</text>
  </svg>`,
};

function cubePath(top, left, right, line) {
  return `<polygon points="50,6 92,27 50,48 8,27" fill="${top}" stroke="${line}" stroke-width="5" stroke-linejoin="round"/>
    <polygon points="8,27 50,48 50,92 8,71" fill="${left}" stroke="${line}" stroke-width="5" stroke-linejoin="round"/>
    <polygon points="92,27 50,48 50,92 92,71" fill="${right}" stroke="${line}" stroke-width="5" stroke-linejoin="round"/>`;
}

// 이겼을 때 꽃가루
export function confetti(n = 40) {
  const colors = ['#ff6b6b', '#ffd43b', '#51cf66', '#4dabf7', '#cc5de8', '#ff922b'];
  let s = '<div class="confetti" aria-hidden="true">';
  for (let i = 0; i < n; i++) {
    const left = Math.random() * 100, delay = Math.random() * 0.8, dur = 1.6 + Math.random() * 1.4;
    const c = colors[i % colors.length], w = 6 + Math.random() * 6;
    s += `<i style="left:${left}%;background:${c};width:${w}px;height:${w * 1.6}px;animation-delay:${delay}s;animation-duration:${dur}s"></i>`;
  }
  return s + '</div>';
}
