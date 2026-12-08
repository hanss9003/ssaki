// 티어와 승점
// 티어는 '반 순위'로 정해집니다. (승점이 높은 순서)
//   1등: 마스터 / 2~3등: 다이아 / 4~5등: 골드 / 6~8등: 실버 / 나머지: 브론즈
// 승점이 같으면 같은 순위(같은 티어)가 됩니다. 승점이 0점이면 브론즈입니다.
import { tierIcon } from './art.js';

export const TIERS = [
  { name: '브론즈', color: '#b8783f', bg: '#f7e6d4', level: 'easy' },
  { name: '실버',   color: '#6f7d8c', bg: '#e9eef3', level: 'easy' },
  { name: '골드',   color: '#b98c00', bg: '#fdf3cc', level: 'normal' },
  { name: '다이아', color: '#3b7be0', bg: '#dce9fd', level: 'hard' },
  { name: '마스터', color: '#a347d1', bg: '#f1e0fa', level: 'hard' },
];

// 위 티어부터 몇 명씩인지 (브론즈는 나머지 모두)
export const QUOTA = [
  { tier: 4, count: 1 }, // 마스터
  { tier: 3, count: 2 }, // 다이아
  { tier: 2, count: 2 }, // 골드
  { tier: 1, count: 3 }, // 실버
];

export const POINTS = { win: 20, lose: -10, draw: 5 };

// 배치고사: 대전을 이만큼 하기 전에는 티어가 정해지지 않음
export const PLACEMENT_GAMES = 5;

export function gamesOf(s) {
  return (s?.wins || 0) + (s?.losses || 0) + (s?.draws || 0);
}
export function isPlaced(s) {
  return gamesOf(s) >= PLACEMENT_GAMES;
}

// 순위 → 티어 번호
export function tierForRank(rank) {
  let upto = 0;
  for (const q of QUOTA) {
    upto += q.count;
    if (rank <= upto) return q.tier;
  }
  return 0;
}

// 이 승점이면 몇 등인지 (others: 다른 학생들의 승점 목록)
export function rankFor(points, others) {
  return 1 + others.filter(x => x > points).length;
}

export function tierIndexFor(points, others) {
  if (!(points > 0)) return 0;
  return tierForRank(rankFor(points, others));
}

function othersOf(id, students) {
  return Object.entries(students || {}).filter(([k]) => k !== id).map(([, s]) => s.points || 0);
}

// 학생의 지금 티어 번호
export function tierOfStudent(id, students, points) {
  const p = points ?? (students?.[id]?.points || 0);
  return tierIndexFor(p, othersOf(id, students));
}

export function rankOfStudent(id, students, points) {
  const p = points ?? (students?.[id]?.points || 0);
  return rankFor(p, othersOf(id, students));
}

// 다음 티어로 올라가려면 몇 점이 더 필요한지
export function nextTierInfo(id, students) {
  const p = students?.[id]?.points || 0;
  const others = othersOf(id, students).sort((a, b) => b - a);
  const cur = tierIndexFor(p, others);
  if (cur >= TIERS.length - 1) return null;
  // 다음 티어의 가장 낮은 순위
  let upto = 0, needRank = 1;
  for (const q of QUOTA) {
    upto += q.count;
    if (q.tier === cur + 1) { needRank = upto; break; }
  }
  const target = others[needRank - 1] ?? 0;
  const need = Math.max(1, target - p);
  return { name: TIERS[cur + 1].name, need, rank: needRank };
}

// 배치고사 중 배지
export function placementBadge(games = 0, small = false) {
  return `<span class="tier placing${small ? ' small' : ''}">${placeIcon(small ? 18 : 30)}배치고사 ${Math.min(games, PLACEMENT_GAMES)}/${PLACEMENT_GAMES}</span>`;
}

function placeIcon(size) {
  return `<svg class="tier-icon" width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3 L35 9 V20 C35 29 28 35 20 38 C12 35 5 29 5 20 V9 Z" fill="#eef2f6" stroke="#9aa7b5" stroke-width="2.5" stroke-dasharray="4 3" stroke-linejoin="round"/><text x="20" y="27" text-anchor="middle" font-size="18" font-weight="900" fill="#7d8a99">?</text></svg>`;
}

// 학생 배지 (배치고사 중이면 배치고사 배지)
export function studentBadge(id, students, small = false) {
  const s = students?.[id];
  if (!isPlaced(s)) return placementBadge(gamesOf(s), small);
  return tierBadge(tierOfStudent(id, students), small);
}

// 대전 상대 찾기와 문제 난이도에 쓰는 티어 (-1: 배치고사 중)
export function matchTier(id, students) {
  return isPlaced(students?.[id]) ? tierOfStudent(id, students) : -1;
}

export function tierBadge(i = 0, small = false) {
  if (i < 0) return placementBadge(0, small).replace(/배치고사 \d+\/\d+/, '배치고사 중');
  const t = TIERS[i] || TIERS[0];
  return `<span class="tier${small ? ' small' : ''}" style="color:${t.color};background:${t.bg};border-color:${t.color}">${tierIcon(i, small ? 18 : 30)}${t.name}</span>`;
}

// 티어 안내 문구 (로비 아래)
export function tierRuleText() {
  let from = 1;
  const parts = QUOTA.map(q => {
    const to = from + q.count - 1;
    const s = `${TIERS[q.tier].name} ${from === to ? from + '등' : from + '~' + to + '등'}`;
    from = to + 1;
    return s;
  });
  parts.push(`${TIERS[0].name} ${from}등부터`);
  return parts.join(' · ');
}
