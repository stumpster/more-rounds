// PLAY OF THE GAME: the title animation, and the graphics over the clip.

import { drawBlob } from './faces.js';

const FONT = 'Impact, "Arial Black", "Haettenschweiler", sans-serif';
const TAU = Math.PI * 2;
const clamp = (v) => Math.min(1, Math.max(0, v));
const out = (t) => 1 - (1 - clamp(t)) ** 3;
const rnd = (n) => Math.abs(Math.sin(n * 127.1) * 43758.5453) % 1;

/** When each thing hits, in seconds, and the sound it makes. */
export const HITS = [[0.15, 'freezeframe'], [0.45, 'freezeframe'], [0.75, 'boom'], [1.2, 'slam'], [1.5, 'mythic'], [1.8, 'freezeframe'], [2.72, 'whoosh']];

function fit(c, text, max, size) {
  c.font = `${size}px ${FONT}`;
  const w = c.measureText(text).width;
  if (w > max) c.font = `${size *= max / w}px ${FONT}`;
  return size;
}
/** Outlined block lettering with a hard shadow. */
function letters(c, text, max, size, fill) {
  size = fit(c, text, max, size);
  c.lineJoin = 'round'; c.lineWidth = size * 0.13; c.strokeStyle = '#17100c';
  c.fillStyle = '#17100c'; c.fillText(text, size * 0.05, size * 0.09);
  c.strokeText(text, 0, 0);
  c.fillStyle = fill; c.fillText(text, 0, 0);
  return size;
}
/** Lands hard: arrives huge, then exactly in place. */
function slam(c, x, y, t, tilt, scale, paint) {
  if (t < 0) return;
  c.save(); c.translate(x, y); c.rotate(tilt);
  const s = scale * (1 + 3.2 * (1 - out(t / 0.13)));
  c.scale(s, s); c.globalAlpha = clamp(t / 0.05); paint(); c.restore();
}

export function drawPotgTitle(c, w, h, star, label, t, calm) {
  if (calm) t = 2.3;
  const { color } = star, late = clamp((t - 1.1) / 0.22), end = clamp((t - 2.68) / 0.32);
  c.save();
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = '#17100c'; c.fillRect(0, 0, w, h);

  // Everything shakes after each hit.
  if (!calm) {
    const hit = HITS.reduce((m, [at], i) => (t >= at && i < 6 ? Math.max(m, (i === 2 || i === 3 ? 26 : 15) * (1 - clamp((t - at) / 0.3))) : m), 0);
    c.translate((rnd(t * 91) - 0.5) * hit * 2, (rnd(t * 57) - 0.5) * hit * 2);
  }

  // Sunburst, spinning fast and settling
  const cx = w / 2, cy = h * 0.56, spin = calm ? 0 : t * 0.5 + 5 * (1 - out(t / 1.6)), R = w + h;
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * TAU + spin;
    c.fillStyle = color; c.globalAlpha = k % 2 ? 0.85 : 0.5;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); c.lineTo(cx + Math.cos(a + TAU / 16) * R, cy + Math.sin(a + TAU / 16) * R); c.fill();
  }
  c.globalAlpha = 1;
  const glow = c.createRadialGradient(cx, cy, 0, cx, cy, h * 0.75);
  glow.addColorStop(0, '#fff6cfe0'); glow.addColorStop(0.35, '#ffd23f70'); glow.addColorStop(1, '#17100c80');
  c.fillStyle = glow; c.fillRect(-50, -50, w + 100, h + 100);

  // Explosions going off behind it all
  if (!calm) for (let k = 0; k < 16; k++) {
    const u = (t - 0.7 - k * 0.13) / 0.5;
    if (u < 0 || u > 1) continue;
    const x = w * rnd(k + 3), y = h * rnd(k + 40), r = h * (0.08 + 0.16 * rnd(k + 9)) * out(u);
    c.globalAlpha = 1 - u; c.fillStyle = k % 2 ? '#ffb35c' : '#fff'; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    c.lineWidth = 10 * (1 - u); c.strokeStyle = '#ff6a2b'; c.beginPath(); c.arc(x, y, r * 1.35, 0, TAU); c.stroke();
  }
  c.globalAlpha = 1;

  // The star of the show drops in and squashes
  const r = Math.min(h * 0.19, w * 0.14), drop = t - 1.08;
  if (drop > 0) {
    const f = clamp(drop / 0.12), landed = drop - 0.12, squash = landed > 0 && !calm ? 0.38 * Math.exp(-landed * 7) * Math.cos(landed * 22) : -0.2;
    if (landed > 0 && landed < 0.5 && !calm) { c.lineWidth = 26 * (1 - landed * 2); c.strokeStyle = '#fff'; c.beginPath(); c.ellipse(cx, h * 0.66, w * 0.6 * out(landed * 2), h * 0.16 * out(landed * 2), 0, 0, TAU); c.stroke(); }
    const zoom = 1 + (calm ? 0 : 0.06 * Math.max(0, landed)) + 11 * end ** 3;   // finally flies into the camera
    c.save(); c.translate(cx, h * 0.52 - (1 - f) * h); c.scale(zoom, zoom); c.rotate(calm ? 0 : Math.sin(t * 9) * 0.05);
    c.fillStyle = '#17100c'; c.beginPath(); c.arc(0, 0, r * 1.07, 0, TAU); c.fill();
    drawBlob(c, r, color, star.face, 0.1, { stretch: squash });
    c.restore();
  }

  // Confetti, thrown up when they land
  if (t > 1.2 && !calm) for (let k = 0; k < 130; k++) {
    const s = t - 1.2 - rnd(k + 70) * 0.25;
    if (s < 0) continue;
    const a = -Math.PI / 2 + (rnd(k) - 0.5) * 2.3, v = h * (0.9 + 1.5 * rnd(k + 200));
    const x = cx + Math.cos(a) * v * s * 1.1, y = h * 0.62 + Math.sin(a) * v * s + h * 1.3 * s * s;
    c.save(); c.translate(x, y); c.rotate(k + s * 9); c.scale(1, Math.cos(s * 14 + k));
    c.fillStyle = ['#ffd23f', '#fff', '#5fe0f5', '#ff6fae', color][k % 5]; c.fillRect(-h * 0.011, -h * 0.006, h * 0.022, h * 0.012);
    c.restore();
  }

  // The words land one at a time, then make room
  const size = h * 0.34, up = out(late);
  const word = (text, at, x0, y0, x1, y1, tilt, s0, s1, fill) => slam(c, w * (x0 + (x1 - x0) * up), h * (y0 + (y1 - y0) * up), t - at, tilt * (1 - 0.5 * up), s0 + (s1 - s0) * up, () => letters(c, text, w * 0.95, size, fill));
  if (end < 0.5) {
    word('PLAY', 0.15, 0.34, 0.26, 0.24, 0.14, -0.09, 1.05, 0.52, '#fff');
    word('GAME', 0.75, 0.52, 0.76, 0.76, 0.14, -0.05, 1.3, 0.52, '#fff');
    word('OF THE', 0.45, 0.62, 0.5, 0.5, 0.13, 0.05, 0.6, 0.34, '#ffd23f');
    slam(c, cx, h * 0.8, t - 1.5, -0.03, 1, () => {
      c.fillStyle = '#17100c'; c.fillRect(-w, -h * 0.092, w * 2, h * 0.184);
      c.fillStyle = color; c.fillRect(-w, -h * 0.092, w * 2, h * 0.012); c.fillRect(-w, h * 0.08, w * 2, h * 0.012);
      const s = fit(c, star.name.toUpperCase(), w * 0.8, h * 0.15); c.fillStyle = '#fff'; c.fillText(star.name.toUpperCase(), 0, s * 0.04);
    });
    slam(c, cx, h * 0.93, t - 1.8, 0.02, 1, () => {
      const s = fit(c, label.toUpperCase(), w * 0.6, h * 0.06), tw = c.measureText(label.toUpperCase()).width;
      c.fillStyle = '#ffd23f'; c.fillRect(-tw / 2 - s * 0.6, -s * 0.68, tw + s * 1.2, s * 1.36); c.fillStyle = '#17100c'; c.fillText(label.toUpperCase(), 0, s * 0.04);
    });
  }
  // White flash on the big hits, and out into the clip
  const flash = calm ? 0 : Math.max(...[0.15, 0.45, 0.75, 1.2].map((at) => (t >= at ? 0.75 * (1 - clamp((t - at) / 0.14)) : 0)), end ** 2);
  c.globalAlpha = flash; c.fillStyle = '#fff'; c.fillRect(-60, -60, w + 120, h + 120);
  c.restore();
}

const COUNT = ['', '', 'DOUBLE', 'TRIPLE', 'QUADRUPLE', 'QUINTUPLE'];
/** Frame around the clip. `t` seconds in; `count` kills so far, the last one `since` seconds ago. */
export function drawPotgFrame(c, w, h, star, label, t, { count, since }, calm) {
  const bar = h * 0.1;
  c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = '#17100c'; c.fillRect(0, 0, w, bar); c.fillRect(0, h - bar, w, bar);
  c.fillStyle = star.color; c.fillRect(0, bar - h * 0.008, w, h * 0.008); c.fillRect(0, h - bar, w, h * 0.008);
  fit(c, 'PLAY OF THE GAME', w * 0.6, bar * 0.62); c.fillStyle = '#ffd23f'; c.fillText('PLAY OF THE GAME', w / 2, bar * 0.5);
  const s = Math.min(bar * 0.55, w * 0.04), x = w * 0.03;
  c.save(); c.translate(x + s * 0.9, h - bar * 0.42); drawBlob(c, bar * 0.33, star.color, star.face, 0.1, { gun: false }); c.restore();
  c.textAlign = 'left'; c.font = `${s}px ${FONT}`; c.fillStyle = '#fff'; c.fillText(star.name.toUpperCase(), x + s * 2.2, h - bar * 0.45);
  const nw = c.measureText(star.name.toUpperCase()).width;
  c.font = `${s * 0.7}px ${FONT}`; c.fillStyle = star.color; c.fillText(label.toUpperCase(), x + s * 2.7 + nw, h - bar * 0.44);
  if (count > 1 && since < 1.3) {
    c.textAlign = 'center'; c.globalAlpha = clamp((1.3 - since) * 4);
    slam(c, w / 2, h * 0.24, calm ? 1 : since, -0.05, 1, () => letters(c, `${COUNT[Math.min(5, count)]}!`, w * 0.7, h * 0.15, '#ffd23f'));
  }
  if (t < 0.3 && !calm) { c.globalAlpha = 1 - t / 0.3; c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); }
  c.restore();
}
