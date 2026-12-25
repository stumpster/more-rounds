// The opening titles. Each player gets a different style of title card; each
// moves for FREEZE seconds, stops dead, then slams the name down.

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

/** Centred text, wrapped to `max` wide. */
function paragraph(c, text, x, y, max, lineHeight) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const next = `${lines[lines.length - 1]} ${word}`.trim();
    if (c.measureText(next).width > max) lines.push(word); else lines[lines.length - 1] = next;
  }
  lines.forEach((s, k) => c.fillText(s, x, y + k * lineHeight));
}

const TYPE = '"Courier New", monospace', SERIF = 'Rockwell, "Bookman Old Style", Georgia, serif';
/** One line of text at (x, y), shrunk to fit `max`. Returns its size. */
function line(c, text, x, y, max, size, family, color, weight = '700') {
  c.font = `${weight} ${size}px ${family}`;
  const w = c.measureText(text).width;
  if (w > max) c.font = `${weight} ${size *= max / w}px ${family}`;
  c.fillStyle = color; c.fillText(text, x, y);
  return size;
}
const at = (c, x, y, tilt, scale, paint) => { c.save(); c.translate(x, y); c.rotate(tilt); c.scale(scale, scale); paint(); c.restore(); };

/** Everything a style needs: `u` seconds in, `q` seconds since the freeze (negative before it). */
function freezeFrame({ c, w, h, p, card, u, calm, left, side, bx, by, r }) {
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
    paragraph(c, card.line, tx, h * 0.72, max, h * 0.05);
    c.globalAlpha = 1;
  }
}

/** Police line-up: lights on, camera flash, name on the board. */
function mugshot({ c, w, h, p, card, u, q, r }) {
  const lit = q >= 0;
  c.fillStyle = lit ? '#cfc8b4' : '#26241f'; c.fillRect(0, 0, w, h);
  c.textAlign = 'left';
  for (let i = 0; i < 9; i++) {   // height chart
    const y = h * (0.06 + i * 0.105);
    c.fillStyle = lit ? '#8a8371' : '#38352d'; c.fillRect(0, y, w, i % 2 ? 2 : 5);
    if (i % 2 === 0) { c.font = `700 ${h * 0.035}px ${TYPE}`; c.fillText(`${7 - i / 2} ft`, w * 0.03, y + h * 0.035); c.fillText(`${7 - i / 2} ft`, w * 0.9, y + h * 0.035); }
  }
  c.textAlign = 'center';
  const R = r * 0.95, y = h * 0.4, drop = lit ? 0 : 1 - out(u / (FREEZE * 0.8));
  c.save(); c.translate(w / 2, y - drop * h * 0.7);
  if (lit) { c.fillStyle = '#0003'; c.beginPath(); c.arc(R * 0.2, R * 0.12, R, 0, 7); c.fill(); }
  drawBlob(c, R, p.color, p.face, Math.PI / 2 - 0.25, { gun: false });
  c.restore();
  if (!lit) { c.fillStyle = '#000c'; c.fillRect(0, 0, w, h); return; }
  slam(c, w / 2, h * 0.77, q - 0.08, 0.015, () => {
    const bw = w * 0.52, bh = h * 0.27;
    c.fillStyle = '#17191b'; c.fillRect(-bw / 2, -bh / 2, bw, bh);
    c.strokeStyle = '#f2efe6'; c.lineWidth = 4; c.strokeRect(-bw / 2 + 9, -bh / 2 + 9, bw - 18, bh - 18);
    line(c, p.name.toUpperCase(), 0, -bh * 0.2, bw * 0.86, bh * 0.38, TYPE, '#f2efe6');
    if (q > 0.36) line(c, `ALIAS: ${card.nick.toUpperCase()}`, 0, bh * 0.1, bw * 0.86, bh * 0.17, TYPE, p.color);
    if (q > 0.6) line(c, card.line, 0, bh * 0.31, bw * 0.88, bh * 0.12, TYPE, '#c9c5b8', '400');
  });
}

/** A wanted poster, nailed up hard. */
function wanted({ c, w, h, p, card, u, q, calm }) {
  c.fillStyle = '#4a3120'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 9; i++) {   // planks
    c.fillStyle = i % 2 ? '#543924' : '#432b1b'; c.fillRect(0, h * i / 9, w, h / 9 - 4);
    c.fillStyle = '#2e1d11'; c.fillRect(w * ((i * 0.37) % 1), h * i / 9, 4, h / 9);
  }
  const f = out(u / FREEZE), H = h * 0.92, W = H * 0.72;
  at(c, w / 2, h / 2 + (1 - f) * h * 0.4, -0.035 + (1 - f) * 0.9, (3 - 2 * f) * (calm || q < 0 ? 1 : 1 + 0.02 * q), () => {
    c.fillStyle = '#0006'; c.fillRect(-W / 2 + 12, -H / 2 + 14, W, H);
    c.fillStyle = '#e8d3a2'; c.fillRect(-W / 2, -H / 2, W, H);
    c.strokeStyle = '#4b2f16'; c.lineWidth = 5; c.strokeRect(-W / 2 + 14, -H / 2 + 14, W - 28, H - 28);
    line(c, 'WANTED', 0, -H * 0.39, W * 0.82, H * 0.15, SERIF, '#3a2210');
    c.fillStyle = '#c9ae76'; c.fillRect(-W * 0.36, -H * 0.3, W * 0.72, H * 0.36);
    c.save(); c.beginPath(); c.rect(-W * 0.36, -H * 0.3, W * 0.72, H * 0.36); c.clip();
    c.translate(-W * 0.05, -H * 0.075); drawBlob(c, H * 0.115, p.color, p.face, -0.25); c.restore();
    if (q > 0.05) line(c, p.name.toUpperCase(), 0, H * 0.14, W * 0.84, H * 0.12, SERIF, '#3a2210');
    if (q > 0.3) line(c, `“${card.nick}”`, 0, H * 0.235, W * 0.8, H * 0.058, SERIF, '#8c2415');
    if (q > 0.55) { c.font = `400 ${H * 0.034}px ${SERIF}`; c.fillStyle = '#3a2210'; paragraph(c, card.line, 0, H * 0.305, W * 0.8, H * 0.042); }
    if (q > 0.75) line(c, 'REWARD: ONE UPGRADE', 0, H * 0.43, W * 0.8, H * 0.05, SERIF, '#3a2210');
    c.fillStyle = '#2b2b2b'; for (const x of [-1, 1]) { c.beginPath(); c.arc(x * W * 0.45, -H * 0.46, 7, 0, 7); c.fill(); }
  });
}

/** Three slashes of screen, each a different close-up. */
function splitScreen({ c, w, h, p, card, u, q, r }) {
  c.fillStyle = '#0d0b0a'; c.fillRect(0, 0, w, h);
  const shots = [[2.7, -0.25, 0.15, 0.55], [1.15, 0, 0, 0.1], [2.5, -0.95, -0.12, 0.35]];   // zoom, look x, look y, tint
  shots.forEach(([zoom, lx, ly, tint], i) => {
    const f = out((u - i * 0.13) / 0.2);
    if (f <= 0) return;
    const slant = w * 0.045, x0 = w * i / 3, x1 = w * (i + 1) / 3, dy = (i % 2 ? 1 : -1) * h * (1 - f);
    c.save(); c.translate(0, dy);
    c.beginPath(); c.moveTo(i ? x0 + slant + 5 : 0, 0); c.lineTo(i < 2 ? x1 + slant - 5 : w, 0); c.lineTo(i < 2 ? x1 - slant - 5 : w, h); c.lineTo(i ? x0 - slant + 5 : 0, h); c.clip();
    c.fillStyle = i === 1 ? CREAM : p.color; c.fillRect(0, 0, w, h);
    c.fillStyle = `rgba(0,0,0,${tint})`; c.fillRect(0, 0, w, h);
    const R = r * 0.62 * zoom;
    c.translate((x0 + x1) / 2 + lx * R, h * 0.42 + ly * R);
    if (i !== 1) { c.fillStyle = '#0005'; c.beginPath(); c.arc(R * 0.06, R * 0.06, R, 0, 7); c.fill(); }
    drawBlob(c, R, p.color, p.face, 0);
    c.restore();
  });
  slam(c, w / 2, h * 0.76, q - 0.05, -0.03, () => {
    c.fillStyle = '#000d'; c.fillRect(-w, -h * 0.13, w * 2, h * 0.6);
    const size = fitted(c, p.name.toUpperCase(), w * 0.8, h * 0.2);
    c.fillStyle = CREAM; c.fillText(p.name.toUpperCase(), 0, size * 0.04);
  });
  slam(c, w / 2, h * 0.615, q - 0.32, -0.03, () => {
    const text = `“${card.nick.toUpperCase()}”`, size = fitted(c, text, w * 0.6, h * 0.075), tw = c.measureText(text).width;
    c.fillStyle = p.color; c.fillRect(-tw / 2 - 18, -size * 0.65, tw + 36, size * 1.3);
    c.fillStyle = '#14100e'; c.fillText(text, 0, size * 0.04);
  });
  if (q > 0.6) line(c, card.line, w / 2, h * 0.935, w * 0.75, h * 0.036, 'Bahnschrift, "Trebuchet MS", sans-serif', CREAM, '600');
}

/** Security camera. Zoom. Enhance. */
function cctv({ c, w, h, p, card, u, q, r, calm }) {
  c.fillStyle = '#0c1a12'; c.fillRect(0, 0, w, h);
  const zoom = q < 0 ? 0.4 : q < 0.14 && !calm ? 0.7 : 1, R = r * 1.05 * zoom, x = q < 0 ? w * (0.2 + 0.25 * u / FREEZE) : w * 0.3, y = h * 0.5;
  c.strokeStyle = '#1f4a30'; c.lineWidth = 3;   // a corridor
  for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { c.beginPath(); c.moveTo(sx * w, sy * h); c.lineTo(w * (0.35 + 0.3 * sx), h * (0.3 + 0.3 * sy)); c.stroke(); }
  c.strokeRect(w * 0.35, h * 0.3, w * 0.3, h * 0.3);
  at(c, x, y, 0, 1, () => drawBlob(c, R, p.color, p.face, 0, { stride: q < 0 ? Math.sin(u * 30) : 0 }));
  c.fillStyle = '#2bff8a24'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#0005'; for (let k = 0; k < h; k += 5) c.fillRect(0, k, w, 2);
  c.fillStyle = '#b8ffd6';
  const rnd = (n) => Math.abs(Math.sin(n * 127.1 + Math.floor(u * 24) * 311.7) * 43758.5453) % 1;
  for (let k = 0; k < (q < 0.14 ? 70 : 14); k++) c.fillRect(rnd(k) * w, rnd(k + 99) * h, 26, 2);   // static
  if (q >= 0) {   // brackets lock on
    const b = R * (1.35 + 0.8 * (1 - out(q / 0.25))), n = R * 0.35;
    c.strokeStyle = '#ff5a4a'; c.lineWidth = 5;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) { c.beginPath(); c.moveTo(x + sx * b, y + sy * (b - n)); c.lineTo(x + sx * b, y + sy * b); c.lineTo(x + sx * (b - n), y + sy * b); c.stroke(); }
  }
  c.textAlign = 'left';
  const G = '#c8ffde', tx = w * 0.57, max = w * 0.4;
  line(c, `CAM 0${card.style + 1}  03:4${Math.floor(u) % 10}:${String(Math.floor(u * 60) % 60).padStart(2, '0')}`, w * 0.03, h * 0.06, w * 0.5, h * 0.035, TYPE, G);
  if (Math.floor(u * 3) % 2 === 0 || calm) { c.fillStyle = '#ff5a4a'; c.beginPath(); c.arc(w * 0.9, h * 0.06, h * 0.013, 0, 7); c.fill(); }
  line(c, 'REC', w * 0.915, h * 0.06, w * 0.08, h * 0.035, TYPE, G);
  const typed = (text, from, speed) => text.slice(0, Math.max(0, Math.floor((q - from) * speed)));
  c.fillStyle = '#04100ac0'; if (q > 0.1) c.fillRect(tx - w * 0.02, h * 0.27, max + w * 0.04, h * 0.44);
  if (q > 0.1) line(c, 'MATCH FOUND', tx, h * 0.325, max, h * 0.036, TYPE, '#ff5a4a');
  // Size is set from the whole name, so it does not jump about while typing.
  const typeLine = (text, y0, size, color, from, speed) => {
    c.font = `700 ${size}px ${TYPE}`; line(c, typed(text, from, speed), tx, y0, 1e9, Math.min(size, size * max / c.measureText(text).width), TYPE, color);
  };
  typeLine(p.name.toUpperCase(), h * 0.43, h * 0.13, G, 0.14, 45);
  typeLine(`AKA "${card.nick.toUpperCase()}"`, h * 0.545, h * 0.055, p.color, 0.36, 70);
  typeLine(card.line, h * 0.64, h * 0.034, G, 0.6, 110);
  c.textAlign = 'center';
}

/** Dealt face down, flipped over. */
function playingCard({ c, w, h, p, card, u, q, calm }) {
  c.fillStyle = '#0f4a33'; c.fillRect(0, 0, w, h);
  const glow = c.createRadialGradient(w / 2, h / 2, h * 0.1, w / 2, h / 2, w * 0.6);
  glow.addColorStop(0, '#2f8a5e'); glow.addColorStop(1, '#0a2c1f'); c.fillStyle = glow; c.fillRect(0, 0, w, h);
  const H = h * 0.86, W = H * 0.68, f = Math.min(1, u / FREEZE), turn = Math.cos(f * Math.PI), face = turn < 0;
  const suit = (x, y, s, up = 1) => {   // a spade in the player's colour
    c.save(); c.translate(x, y); c.scale(s, s * up); c.fillStyle = p.color; c.beginPath();
    c.moveTo(0, -1); c.bezierCurveTo(0.3, -0.5, 1, -0.2, 0.75, 0.35); c.bezierCurveTo(0.6, 0.65, 0.2, 0.6, 0.08, 0.35); c.lineTo(0.28, 0.95); c.lineTo(-0.28, 0.95); c.lineTo(-0.08, 0.35);
    c.bezierCurveTo(-0.2, 0.6, -0.6, 0.65, -0.75, 0.35); c.bezierCurveTo(-1, -0.2, -0.3, -0.5, 0, -1); c.fill(); c.restore();
  };
  c.save(); c.translate(w * 0.29 + (1 - out(f)) * w * 0.6, h / 2); c.rotate(-0.08 + (1 - f) * 0.8);
  c.scale(Math.max(0.02, Math.abs(turn)) * (calm || q < 0 ? 1 : 1 + 0.02 * q), 1);
  c.fillStyle = '#0006'; c.beginPath(); c.roundRect(-W / 2 + 10, -H / 2 + 14, W, H, 22); c.fill();
  c.fillStyle = '#fbf8ef'; c.beginPath(); c.roundRect(-W / 2, -H / 2, W, H, 22); c.fill();
  if (!face) {
    c.save(); c.beginPath(); c.roundRect(-W / 2 + 16, -H / 2 + 16, W - 32, H - 32, 12); c.clip(); c.fillStyle = '#8f1f2b'; c.fillRect(-W, -H, W * 2, H * 2);
    c.strokeStyle = '#e8b9a0'; c.lineWidth = 3; const gap = H / 16; c.beginPath();
    for (let k = -14; k <= 14; k++) for (const s of [-1, 1]) { c.moveTo(k * gap - s * H / 2, -H / 2); c.lineTo(k * gap + s * H / 2, H / 2); }
    c.stroke();
    c.restore();
  } else {
    const initial = [...p.name.toUpperCase()][0] ?? '?';
    for (const s of [-1, 1]) at(c, s * W * 0.39, s * H * 0.41, s > 0 ? Math.PI : 0, 1, () => { line(c, initial, 0, 0, W * 0.16, H * 0.11, SERIF, '#1b1b1b'); suit(0, H * 0.085, H * 0.03); });
    c.fillStyle = p.color; c.globalAlpha = 0.16; c.fillRect(-W * 0.29, -H * 0.4, W * 0.58, H * 0.8); c.globalAlpha = 1;
    c.strokeStyle = '#1b1b1b'; c.lineWidth = 3; c.strokeRect(-W * 0.29, -H * 0.4, W * 0.58, H * 0.8);
    c.save(); c.beginPath(); c.rect(-W * 0.29, -H * 0.4, W * 0.58, H * 0.8); c.clip();
    for (const s of [0, 1]) at(c, 0, 0, s * Math.PI, 1, () => at(c, -W * 0.03, -H * 0.2, 0, 1, () => drawBlob(c, H * 0.14, p.color, p.face, -0.2)));
    c.restore();
    c.fillStyle = '#1b1b1b'; c.fillRect(-W * 0.29, -2, W * 0.58, 4);
  }
  c.restore();
  slam(c, w * 0.73, h * 0.38, q - 0.06, -0.04, () => { const size = fitted(c, p.name.toUpperCase(), w * 0.44, h * 0.22); c.fillStyle = '#0008'; c.fillText(p.name.toUpperCase(), size * 0.05, size * 0.06); c.fillStyle = CREAM; c.fillText(p.name.toUpperCase(), 0, 0); });
  slam(c, w * 0.73, h * 0.57, q - 0.34, -0.04, () => line(c, `“${card.nick}”`, 0, 0, w * 0.42, h * 0.085, SERIF, '#ffd76a'));
  if (q > 0.6) { c.font = `600 ${h * 0.036}px ${SERIF}`; c.fillStyle = CREAM; paragraph(c, card.line, w * 0.73, h * 0.7, w * 0.4, h * 0.05); }
}

/** Front page news, spinning in. */
function newspaper({ c, w, h, p, card, u, q, calm }) {
  c.fillStyle = '#15130f'; c.fillRect(0, 0, w, h);
  c.save(); c.translate(w / 2, h / 2); c.fillStyle = `${p.color}2e`;   // rays
  for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2 + (calm ? 0 : u * 0.35); c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * w, Math.sin(a) * w); c.lineTo(Math.cos(a + 0.22) * w, Math.sin(a + 0.22) * w); c.fill(); }
  c.restore();
  const f = out(u / FREEZE), W = Math.min(w * 0.8, h * 1.35), H = h * 0.9, INKY = '#1c1a17';
  at(c, w / 2, h / 2, -0.045 - (1 - f) * 11, (0.05 + 0.95 * f) * (calm || q < 0 ? 1 : 1 + 0.02 * q), () => {
    c.fillStyle = '#ece5d3'; c.fillRect(-W / 2, -H / 2, W, H);
    line(c, 'THE DAILY BLOB', 0, -H * 0.415, W * 0.7, H * 0.095, SERIF, INKY);
    c.fillStyle = INKY; c.fillRect(-W * 0.47, -H * 0.355, W * 0.94, 3); c.fillRect(-W * 0.47, -H * 0.3, W * 0.94, 3);
    line(c, 'LATE EDITION   *   STILL NO SUSPECTS   *   PRICE: ONE BULLET', 0, -H * 0.326, W * 0.9, H * 0.027, SERIF, INKY, '400');
    const size = fitted(c, `${p.name.toUpperCase()} AT LARGE`, W * 0.92, H * 0.18); c.fillStyle = INKY; c.fillText(`${p.name.toUpperCase()} AT LARGE`, 0, -H * 0.19 + size * 0.03);
    c.fillStyle = '#cfc6b0'; c.fillRect(-W * 0.47, -H * 0.075, W * 0.44, H * 0.52);
    c.save(); c.beginPath(); c.rect(-W * 0.47, -H * 0.075, W * 0.44, H * 0.52); c.clip();
    at(c, -W * 0.27, H * 0.23, 0, 1, () => drawBlob(c, H * 0.16, p.color, p.face, -0.2)); c.restore();
    if (q > 0.28) line(c, `Known as “${card.nick}”`, W * 0.235, -H * 0.03, W * 0.45, H * 0.065, SERIF, '#8c2415');
    if (q > 0.5) { c.font = `700 ${H * 0.042}px ${SERIF}`; c.fillStyle = INKY; paragraph(c, card.line, W * 0.235, H * 0.05, W * 0.44, H * 0.052); }
    c.fillStyle = '#1c1a1755';   // the rest of the story
    for (let k = 0; k < 9; k++) for (const col of [0.01, 0.245]) c.fillRect(W * col, H * (0.185 + k * 0.03), W * (k === 8 ? 0.13 : 0.215), H * 0.011);
  });
}

const SCENES = [freezeFrame, mugshot, wanted, splitScreen, cctv, playingCard, newspaper];
export const INTRO_STYLES = SCENES.length;

/** Draw every style out of sight, so fonts and graphics are ready before the titles need them. */
export function warmUp() {
  const w = innerWidth, h = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  const c = Object.assign(document.createElement('canvas'), { width: w * dpr, height: h * dpr }).getContext('2d');
  c.scale(dpr, dpr);
  const players = ['ABCDEFGHI', 'JKLMNOPQR', 'STUVWXYZ'].map((name, id) => ({ id, name, color: '#ff7a3d', face: { eyes: 0, mouth: 0 } }));
  const nick = 'The Quick Brown Fox', line = 'Jumps over lazy dogs. Never packs a very big quiz.';
  // One frame at a time, so the lobby never freezes for long.
  const jobs = SCENES.flatMap((_, style) => [0.05, 0.3, 0.6, 1.8].map((t, k) => ({ style, t, id: k % 3 })));
  const next = () => {
    const job = jobs.shift();
    if (!job) return;
    drawIntro(c, w, h, { seconds: 2.3, cards: [{ id: job.id, nick, line, style: job.style }] }, players, job.t, false);
    createImageBitmap(c.canvas, 0, 0, 1, 1).then((b) => { b.close(); setTimeout(next, 30); });   // make the browser really draw it
  };
  next();
}

export function drawIntro(c, w, h, intro, players, t, calm) {
  const { i, u: raw } = introAt(intro, t);
  const card = intro.cards[i], p = players.find((o) => o.id === card?.id);
  c.fillStyle = '#0d0b0a'; c.fillRect(0, 0, w, h);
  if (!p) return;
  const u = calm ? Math.max(raw, FREEZE + 0.5) : raw;
  const left = i % 2 === 0, side = left ? 1 : -1;
  const bx = w * (left ? 0.27 : 0.73), by = h * 0.56, r = Math.min(w * 0.15, h * 0.25);

  const q = u - FREEZE;
  c.save();
  const exit = calm ? 0 : Math.max(0, (u - (intro.seconds - 0.12)) / 0.12);
  c.translate(-side * w * 1.1 * exit * exit, 0);
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineCap = 'butt';
  (SCENES[card.style] ?? freezeFrame)({ c, w, h, p, card, u, q, calm, left, side, bx, by, r });
  c.restore();
  if (!calm && q >= 0 && q < 0.16) { c.fillStyle = '#fff'; c.globalAlpha = 0.85 * (1 - q / 0.16); c.fillRect(0, 0, w, h); c.globalAlpha = 1; }
  c.textBaseline = 'alphabetic';
}
