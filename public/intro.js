// The opening titles: whip in, freeze, slam the name down, cut.

import { drawBlob } from './faces.js';

const FREEZE = 0.5;     // seconds of movement before each freeze-frame
const FONT = 'Impact, "Arial Black", "Haettenschweiler", sans-serif';
const CREAM = '#fff3d9';
const out = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

function fitted(c, text, max, size) {
  c.font = `${size}px ${FONT}`;
  const w = c.measureText(text).width;
  if (w > max) c.font = `${size * max / w}px ${FONT}`;
  return Math.min(size, size * max / w);
}

/** Text that lands hard: huge for an instant, then exactly in place. */
function slam(c, x, y, t, tilt, paint) {
  if (t < 0) return;
  const s = 1 + 1.6 * (1 - out(t / 0.11));
  c.save(); c.translate(x, y); c.rotate(tilt); c.scale(s, s);
  c.globalAlpha = Math.min(1, t / 0.05);
  paint(); c.restore();
}

/** Which title card is up, and how long it has been up. */
export function introAt(intro, t) {
  const i = Math.min(intro.cards.length - 1, Math.max(0, Math.floor(t / intro.seconds)));
  return { i, u: t - i * intro.seconds, frozen: t - i * intro.seconds >= FREEZE };
}

export function drawIntro(c, w, h, intro, players, t, calm) {
  const { i, u: raw } = introAt(intro, t);
  const card = intro.cards[i], p = players.find((o) => o.id === card?.id);
  c.fillStyle = '#0d0b0a'; c.fillRect(0, 0, w, h);
  if (!p) return;
  const u = calm ? Math.max(raw, FREEZE + 0.5) : raw;
  const left = i % 2 === 0, side = left ? 1 : -1;
  const bx = w * (left ? 0.27 : 0.73), by = h * 0.56, r = Math.min(w * 0.15, h * 0.25);

  c.save();
  const exit = calm ? 0 : Math.max(0, (u - (intro.seconds - 0.12)) / 0.12);
  c.translate(-side * w * 1.1 * exit * exit, 0);

  if (u < FREEZE) {
    // Live action: speed lines, and the blob skids into frame.
    const f = u / FREEZE;
    c.fillStyle = p.color; c.globalAlpha = 0.14; c.fillRect(0, 0, w, h);
    c.globalAlpha = 0.35;
    for (let k = 0; k < 34; k++) {
      const y = ((k * 0.618) % 1) * h, len = w * (0.15 + ((k * 0.37) % 1) * 0.4), x = ((k * 0.73 + u * 5) % 1.5 - 0.3) * w;
      c.fillRect(left ? x : w - x - len, y, len, 2 + (k % 4) * 2);
    }
    c.globalAlpha = 1;
    const zoom = 1.7 - 0.7 * out(f), x = bx - side * w * 0.8 * (1 - out(f * 1.2));
    c.translate(x, by); c.scale(zoom, zoom); c.rotate(side * 0.25 * (1 - f));
    drawBlob(c, r, p.color, p.face, left ? 0 : Math.PI, { stride: Math.sin(u * 40), stretch: 0.22 * (1 - f) });
    c.restore();
    return;
  }

  // Freeze-frame: two-tone backdrop, slow push in.
  const q = u - FREEZE, push = calm ? 1 : 1 + 0.045 * q;
  c.translate(w / 2, h / 2); c.scale(push, push); c.translate(-w / 2, -h / 2);
  c.fillStyle = p.color; c.globalAlpha = 0.2; c.fillRect(-w * 0.1, -h * 0.1, w * 1.2, h * 1.2);
  c.globalAlpha = 0.95;
  c.beginPath();   // slanted slab of colour behind the blob
  const edge = left ? w * 0.47 : w * 0.53, slant = h * 0.13;
  c.moveTo(left ? -w * 0.1 : w * 1.1, -h * 0.1); c.lineTo(edge + slant, -h * 0.1); c.lineTo(edge - slant, h * 1.1); c.lineTo(left ? -w * 0.1 : w * 1.1, h * 1.1);
  c.fill();
  c.save(); c.clip(); c.globalAlpha = 0.2; c.fillStyle = '#000';
  const gap = Math.max(14, h / 38);
  for (let y = 0; y < h * 1.1; y += gap) for (let x = (Math.round(y / gap) % 2) * gap / 2; x < w; x += gap) {
    c.beginPath(); c.arc(x, y, gap * 0.42 * (y / h), 0, 7); c.fill();
  }
  c.restore();
  c.globalAlpha = 1;

  // The blob, cut out with a thick outline like a magazine clipping
  c.save(); c.translate(bx, by); c.rotate(-side * 0.06);
  c.fillStyle = CREAM;
  for (const [x, y, R] of [[0, 0, 1.09], [-0.42, 0.86, 0.36], [0.42, 0.86, 0.36]]) { c.beginPath(); c.arc(x * r, y * r, R * r, 0, 7); c.fill(); }
  c.save(); c.rotate(left ? -0.3 : Math.PI + 0.3); c.beginPath(); c.roundRect(r * 0.7, -r * 0.26, r * 1.17, r * 0.52, r * 0.14); c.fill(); c.restore();
  drawBlob(c, r, p.color, p.face, left ? -0.3 : Math.PI + 0.3);
  c.restore();

  const tx = w * (left ? 0.74 : 0.26), max = w * 0.43, name = p.name.toUpperCase();
  c.textAlign = 'center'; c.textBaseline = 'middle';
  slam(c, tx, h * 0.36, q - 0.06, -0.05, () => {
    const size = fitted(c, name, max, h * 0.24);
    c.fillStyle = '#000'; c.fillText(name, size * 0.05, size * 0.06);
    c.fillStyle = CREAM; c.fillText(name, 0, 0);
  });
  slam(c, tx, h * 0.57, q - 0.34, -0.05, () => {
    const text = `“${card.nick.toUpperCase()}”`, size = fitted(c, text, max * 0.86, h * 0.1), tw = c.measureText(text).width;
    c.fillStyle = CREAM; c.fillRect(-tw / 2 - size * 0.3, -size * 0.66, tw + size * 0.6, size * 1.32);
    c.fillStyle = '#14100e'; c.fillText(text, 0, size * 0.04);
  });
  if (q > 0.62) {
    c.globalAlpha = Math.min(1, (q - 0.62) / 0.12);
    c.fillStyle = CREAM; c.font = `600 ${Math.max(14, h * 0.034)}px Bahnschrift, "Trebuchet MS", sans-serif`;
    const lines = [''];
    for (const word of card.line.split(' ')) {
      const next = `${lines[lines.length - 1]} ${word}`.trim();
      if (c.measureText(next).width > max) lines.push(word); else lines[lines.length - 1] = next;
    }
    lines.forEach((s, k) => c.fillText(s, tx, h * (0.72 + k * 0.05)));
    c.globalAlpha = 1;
  }
  c.restore();
  if (!calm && q < 0.16) { c.fillStyle = '#fff'; c.globalAlpha = 0.85 * (1 - q / 0.16); c.fillRect(0, 0, w, h); c.globalAlpha = 1; }
  c.textBaseline = 'alphabetic';
}
