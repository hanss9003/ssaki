// 위·앞·옆에서 본 모양, 층별 모양을 모눈 그림(SVG)으로 그리기
// 그림 칸 수 = 판 크기 (쉬움·보통 3×3, 어려움 5×5)
import { getViews, getLayers } from './puzzle.js';

const CELL = 30;
const COLORS = {
  top:   ['#8fcaf5', '#5aa9e6', '#2c6ea8'],
  front: ['#ffc98a', '#f39a2b', '#a85f10'],
  side:  ['#a8e3b6', '#5fbf7e', '#2f7f4a'],
  l1:    ['#ffc98a', '#f39a2b', '#a85f10'],
  l2:    ['#8fcaf5', '#5aa9e6', '#2c6ea8'],
  l3:    ['#a8e3b6', '#5fbf7e', '#2f7f4a'],
  l4:    ['#ffadc5', '#f07fa2', '#a8455f'],
};

// grid[r][c] = true/false, r=0 이 그림의 맨 위 줄
function gridSvg(grid, colorKey) {
  const rows = grid.length, cols = grid[0].length;
  const [light, mid, dark] = COLORS[colorKey];
  const pad = 3;
  const w = cols * CELL + pad * 2, h = rows * CELL + pad * 2;
  let s = `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">`;
  s += `<rect x="${pad}" y="${pad}" width="${cols * CELL}" height="${rows * CELL}" rx="4" fill="#fff"/>`;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    s += `<rect x="${pad + c * CELL}" y="${pad + r * CELL}" width="${CELL}" height="${CELL}" fill="none" stroke="#e2e9f2" stroke-width="1"/>`;
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (!grid[r][c]) continue;
    const x = pad + c * CELL + 1.5, y = pad + r * CELL + 1.5, k = CELL - 3;
    s += `<rect x="${x}" y="${y}" width="${k}" height="${k}" rx="4" fill="${mid}" stroke="${dark}" stroke-width="1.6"/>`;
    s += `<rect x="${x + 3}" y="${y + 3}" width="${k - 6}" height="${(k - 6) * 0.42}" rx="2.5" fill="${light}" opacity=".9"/>`;
  }
  return s + '</svg>';
}

// 높이 배열 → 아래가 1층인 그림 격자 (줄 수 = rows)
function columnsToGrid(cols, rows) {
  const g = [];
  for (let r = 0; r < rows; r++) {
    const level = rows - r;
    g.push(cols.map(v => v >= level));
  }
  return g;
}

const card = (title, cls, svg, sub = '') =>
  `<div class="view ${cls}"><div class="view-title">${title}${sub ? `<small>${sub}</small>` : ''}</div>${svg}</div>`;

export function viewsHtml(heights) {
  const n = heights.length;
  const v = getViews(heights, false);
  return card('위', 'v-top', gridSvg(v.top, 'top'), '아래가 앞')
    + card('앞', 'v-front', gridSvg(columnsToGrid(v.front, n), 'front'))
    + card('옆', 'v-side', gridSvg(columnsToGrid(v.side, n), 'side'), '오른쪽 옆');
}

export function topViewHtml(heights) {
  const v = getViews(heights, false);
  return card('위에서 본 모양', 'v-top', gridSvg(v.top, 'top'), '아래가 앞');
}

export function layersHtml(heights) {
  const layers = getLayers(heights, false);
  return layers.map((g, i) => card(`${i + 1}층`, 'v-layer', gridSvg(g, 'l' + Math.min(4, i + 1)))).join('');
}

// 위에서 본 모양에 수를 쓴 그림 (정답 보기용)
export function numbersHtml(heights) {
  const rows = heights.length, cols = heights[0].length;
  const pad = 4;
  const w = cols * CELL + pad * 2, h = rows * CELL + pad * 2;
  let s = `<svg viewBox="0 0 ${w} ${h}" width="${w * 1.3}" height="${h * 1.3}" xmlns="http://www.w3.org/2000/svg">`;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const v = heights[r][c];
    s += `<rect x="${pad + c * CELL + 1}" y="${pad + r * CELL + 1}" width="${CELL - 2}" height="${CELL - 2}" rx="4" fill="${v ? '#ffe2a8' : '#fff'}" stroke="${v ? '#b07a2a' : '#e2e9f2'}" stroke-width="${v ? 1.6 : 1}"/>`;
    if (v) s += `<text x="${pad + c * CELL + CELL / 2}" y="${pad + r * CELL + CELL / 2 + 6}" text-anchor="middle" font-size="17" font-weight="800" fill="#5a3a10">${v}</text>`;
  }
  return s + '</svg>';
}
