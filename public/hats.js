// Hats and hair. Everything is drawn in body radii: the body is a circle of
// radius 0.96 at the origin, so the top of the head is y = -0.96.
// Each entry: { up: how far it sticks out above the head, front, back? }.
// `back` is drawn behind the body. `side` is -1 or 1, the way they are facing.

const TAU = Math.PI * 2;
const oval = (c, fill, x, y, rx, ry = rx, from = 0, to = TAU) => { c.fillStyle = fill; c.beginPath(); c.ellipse(x, y, rx, ry, 0, from, to); c.fill(); };
const dome = (c, fill, x, y, rx, ry) => oval(c, fill, x, y, rx, ry, Math.PI, TAU);
const box = (c, fill, x, y, w, h, r = 0) => { c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
const poly = (c, fill, pts) => { c.fillStyle = fill; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill(); };
const star = (c, fill, x, y, r) => poly(c, fill, Array.from({ length: 10 }, (_, i) => { const a = i / 10 * TAU - Math.PI / 2, d = i % 2 ? r * 0.45 : r; return [x + Math.cos(a) * d, y + Math.sin(a) * d]; }));

export const HATS = [
  /* top hat */ { up: 0.62, front(c) { box(c, '#3b4350', -0.46, -1.56, 0.92, 0.9, 0.05); box(c, '#d8402f', -0.46, -0.93, 0.92, 0.19); oval(c, '#3b4350', 0, -0.72, 0.84, 0.13); } },
  /* cowboy */ { up: 0.5, front(c) {
    c.fillStyle = '#9a6233'; c.beginPath(); c.moveTo(-0.52, -0.7); c.quadraticCurveTo(-0.5, -1.5, -0.24, -1.44); c.quadraticCurveTo(0, -1.24, 0.24, -1.44); c.quadraticCurveTo(0.5, -1.5, 0.52, -0.7); c.fill();
    box(c, '#4d2c14', -0.52, -0.9, 1.04, 0.15);
    c.fillStyle = '#84502a'; c.beginPath(); c.moveTo(-1.2, -1); c.quadraticCurveTo(-0.7, -0.66, 0, -0.68); c.quadraticCurveTo(0.7, -0.66, 1.2, -1); c.quadraticCurveTo(0.8, -0.48, 0, -0.52); c.quadraticCurveTo(-0.8, -0.48, -1.2, -1); c.fill();
  } },
  /* beanie */ { up: 0.42, front(c) { dome(c, '#3f8f7a', 0, -0.62, 0.76, 0.66); box(c, '#f2efe6', -0.82, -0.76, 1.64, 0.25, 0.1); for (let i = -3; i < 4; i++) box(c, '#c9c5b8', i * 0.22 - 0.02, -0.73, 0.04, 0.19); oval(c, '#f2efe6', 0, -1.27, 0.17); } },
  /* baseball cap */ { up: 0.2, front(c, side) { dome(c, '#c8372d', 0, -0.58, 0.79, 0.57); box(c, '#8f2019', side > 0 ? 0.1 : -1.3, -0.68, 1.2, 0.14, 0.07); oval(c, '#fff', side * 0.28, -0.86, 0.13); oval(c, '#8f2019', 0, -1.14, 0.07, 0.05); } },
  /* crown */ { up: 0.42, front(c) { poly(c, '#ffc93c', [[-0.62, -0.62], [-0.72, -1.3], [-0.34, -0.98], [0, -1.42], [0.34, -0.98], [0.72, -1.3], [0.62, -0.62]]); box(c, '#d99a1c', -0.64, -0.75, 1.28, 0.14); [['#e8453c', 0], ['#4db5ff', -0.38], ['#4db5ff', 0.38]].forEach(([f, x]) => oval(c, f, x, -0.86, 0.075)); } },
  /* party hat */ { up: 0.8, front(c) { poly(c, '#ff6fae', [[-0.48, -0.74], [0, -1.68], [0.48, -0.74]]); poly(c, '#ffe45e', [[-0.36, -0.98], [-0.25, -1.19], [0.35, -0.97], [0.44, -0.81]]); poly(c, '#5fe0f5', [[-0.17, -1.35], [-0.09, -1.5], [0.18, -1.33], [0.26, -1.17]]); oval(c, '#fff', 0, -1.68, 0.13); } },
  /* mohawk */ { up: 0.55, front(c) { for (let i = -3; i <= 3; i++) { const a = -Math.PI / 2 + i * 0.2, w = 0.13, tip = 1.52 - Math.abs(i) * 0.07; poly(c, i % 2 ? '#ff3d8b' : '#ff72ad', [[Math.cos(a - w) * 0.88, Math.sin(a - w) * 0.88], [Math.cos(a) * tip, Math.sin(a) * tip], [Math.cos(a + w) * 0.88, Math.sin(a + w) * 0.88]]); } } },
  /* afro */ { up: 0.62, back(c) { for (let i = 0; i < 11; i++) { const a = Math.PI * (0.92 + i * 0.116); oval(c, '#4a2c1a', Math.cos(a) * 0.86, -0.42 + Math.sin(a) * 0.8, 0.4); } oval(c, '#4a2c1a', 0, -0.6, 0.9); },
    front(c) { for (let i = -3; i <= 3; i++) oval(c, '#4a2c1a', i * 0.2, -0.86 + Math.abs(i) * 0.05, 0.2); } },
  /* long hair */ { up: 0.14, back(c) { box(c, '#e2ae48', -1.12, -0.85, 2.24, 1.72, 0.5); }, front(c, side) {
    c.fillStyle = '#f0c25c'; c.beginPath(); c.moveTo(-1, -0.1); c.quadraticCurveTo(-1.08, -1.12, 0, -1.1); c.quadraticCurveTo(1.08, -1.12, 1, -0.1); c.quadraticCurveTo(0.86, -0.62, -side * 0.25, -0.86); c.quadraticCurveTo(-0.86, -0.62, -1, -0.1); c.fill();
  } },
  /* viking */ { up: 0.5, back(c) { for (const s of [-1, 1]) { c.fillStyle = '#f3e6c4'; c.beginPath(); c.moveTo(s * 0.62, -0.72); c.quadraticCurveTo(s * 1.3, -0.72, s * 1.12, -1.46); c.quadraticCurveTo(s * 0.98, -1, s * 0.5, -1); c.fill(); } },
    front(c) { dome(c, '#93a1a9', 0, -0.6, 0.79, 0.62); box(c, '#5d6a72', -0.83, -0.72, 1.66, 0.18, 0.05); box(c, '#5d6a72', -0.07, -1.22, 0.14, 0.6); for (const x of [-0.6, -0.3, 0.3, 0.6]) oval(c, '#d8dfe2', x, -0.63, 0.045); } },
  /* chef */ { up: 0.72, front(c) { for (const [x, y, r] of [[-0.42, -1.26, 0.33], [0.42, -1.26, 0.33], [0, -1.36, 0.38]]) oval(c, '#fff', x, y, r); box(c, '#fff', -0.54, -1.2, 1.08, 0.5); box(c, '#d9dee0', -0.58, -0.84, 1.16, 0.2, 0.04); } },
  /* wizard */ { up: 0.95, front(c, side) { c.fillStyle = '#5b3fa8'; c.beginPath(); c.moveTo(-0.58, -0.7); c.quadraticCurveTo(-0.2, -1.4, -side * 0.42, -1.86); c.quadraticCurveTo(0.3, -1.6, 0.58, -0.7); c.fill(); oval(c, '#46308a', 0, -0.7, 0.98, 0.16); star(c, '#ffd23f', -0.1, -1.02, 0.15); star(c, '#ffd23f', 0.24, -0.88, 0.09); star(c, '#ffd23f', 0.02, -1.42, 0.09); } },
  /* halo */ { up: 0.42, front(c) { c.lineWidth = 0.12; for (const [stroke, y] of [['#d99a1c', -1.19], ['#ffe27a', -1.23]]) { c.strokeStyle = stroke; c.beginPath(); c.ellipse(0, y, 0.54, 0.15, 0, 0, TAU); c.stroke(); } } },
  /* propeller cap */ { up: 0.42, front(c) { ['#e8453c', '#ffd23f', '#4db5ff'].forEach((f, i) => { c.fillStyle = f; c.beginPath(); c.moveTo(0, -0.6); c.ellipse(0, -0.6, 0.78, 0.6, 0, Math.PI * (1 + i / 3), Math.PI * (1 + (i + 1) / 3)); c.fill(); }); box(c, '#5d6a72', -0.03, -1.34, 0.06, 0.18); const w = 0.12 + 0.42 * Math.abs(Math.cos(performance.now() / 90)); oval(c, '#b6e04b', 0, -1.35, w, 0.06); oval(c, '#e8453c', 0, -1.35, 0.06); } },
  /* top knot */ { up: 0.42, front(c) { oval(c, '#23201f', 0, -1.17, 0.24); c.fillStyle = '#23201f'; c.beginPath(); c.moveTo(-0.9, -0.36); c.quadraticCurveTo(-0.92, -1.06, 0, -1.06); c.quadraticCurveTo(0.92, -1.06, 0.9, -0.36); c.quadraticCurveTo(0.62, -0.72, 0, -0.74); c.quadraticCurveTo(-0.62, -0.72, -0.9, -0.36); c.fill(); box(c, '#e8453c', -0.17, -1.05, 0.34, 0.09, 0.04); } },
];

/** How far the hat sticks out above a body of radius r. */
export const hatHeight = (face, r) => (HATS[face?.hat]?.up ?? 0) * r;

/** Call with 'back' before the body and 'front' after the face. */
export function drawHat(c, r, aim, face, layer) {
  const paint = HATS[face?.hat]?.[layer];
  if (!paint) return;
  c.save();
  c.scale(r, r);
  c.rotate(Math.cos(aim) * 0.09);
  paint(c, Math.cos(aim) < 0 ? -1 : 1);
  c.restore();
}
