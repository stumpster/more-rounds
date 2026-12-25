// Blob faces. A face is { eyes, mouth, hat }, picked by the server so everyone sees
// the same one. Everything scales from the body radius r.

import { drawHat } from './hats.js';

const INK = '#10171c', TAU = Math.PI * 2;
const dot = (c, x, y, r, fill = INK) => { c.fillStyle = fill; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };
const path = (c, pts, w, stroke = INK) => {
  c.strokeStyle = stroke; c.lineWidth = w; c.lineCap = c.lineJoin = 'round';
  c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
};
const white = (c, x, y, r, ax, ay, pupil = 0.5) => { dot(c, x, y, r, '#fff'); dot(c, x + ax * r * 0.42, y + ay * r * 0.42, r * pupil); };

// Each draws around (x, y), the point between the eyes. (ax, ay) is the aim direction.
const EYES = [
  /* dots       */ (c, r, x, y) => { for (const s of [-1, 1]) dot(c, x + s * r * 0.24, y, r * 0.13); },
  /* wide       */ (c, r, x, y, ax, ay) => { for (const s of [-1, 1]) white(c, x + s * r * 0.27, y, r * 0.25, ax, ay); },
  /* cyclops    */ (c, r, x, y, ax, ay) => white(c, x, y, r * 0.38, ax, ay, 0.48),
  /* sleepy     */ (c, r, x, y, ax, ay, body) => {
    for (const s of [-1, 1]) {
      const ex = x + s * r * 0.27;
      white(c, ex, y, r * 0.24, ax, Math.max(0.3, ay));
      c.fillStyle = body; c.beginPath(); c.arc(ex, y, r * 0.27, Math.PI, TAU); c.fill();
      path(c, [[ex - r * 0.24, y], [ex + r * 0.24, y]], r * 0.08);
    }
  },
  /* angry      */ (c, r, x, y, ax, ay) => {
    for (const s of [-1, 1]) {
      white(c, x + s * r * 0.26, y + r * 0.03, r * 0.21, ax, ay);
      path(c, [[x + s * r * 0.5, y - r * 0.32], [x + s * r * 0.1, y - r * 0.12]], r * 0.12);
    }
  },
  /* mismatched */ (c, r, x, y, ax, ay) => { white(c, x - r * 0.26, y, r * 0.32, ax, ay, 0.35); white(c, x + r * 0.3, y + r * 0.04, r * 0.17, ax, ay, 0.6); },
  /* shades     */ (c, r, x, y) => {
    c.fillStyle = INK;
    for (const s of [-1, 1]) { c.beginPath(); c.roundRect(x + s * r * 0.29 - r * 0.25, y - r * 0.17, r * 0.5, r * 0.34, r * 0.09); c.fill(); }
    path(c, [[x - r * 0.5, y - r * 0.13], [x + r * 0.5, y - r * 0.13]], r * 0.09);
    for (const s of [-1, 1]) path(c, [[x + s * r * 0.29 - r * 0.12, y + r * 0.04], [x + s * r * 0.29, y - r * 0.08]], r * 0.05, '#ffffffb0');
  },
  /* three      */ (c, r, x, y, ax, ay) => { for (const s of [-1, 1]) white(c, x + s * r * 0.31, y + r * 0.06, r * 0.18, ax, ay); white(c, x, y - r * 0.24, r * 0.18, ax, ay); },
  /* eyepatch   */ (c, r, x, y, ax, ay) => {
    white(c, x + r * 0.27, y, r * 0.24, ax, ay);
    path(c, [[x - r * 0.62, y - r * 0.3], [x + r * 0.55, y - r * 0.34]], r * 0.07);
    dot(c, x - r * 0.27, y - r * 0.01, r * 0.25);
  },
  /* cheerful   */ (c, r, x, y) => {
    c.strokeStyle = INK; c.lineWidth = r * 0.11; c.lineCap = 'round';
    for (const s of [-1, 1]) { c.beginPath(); c.arc(x + s * r * 0.27, y + r * 0.08, r * 0.17, Math.PI * 1.08, Math.PI * 1.92); c.stroke(); }
  },
];

// Each draws around (x, y), the middle of the mouth.
const curve = (c, x, y, w, bend, line) => {
  c.strokeStyle = INK; c.lineWidth = line; c.lineCap = 'round';
  c.beginPath(); c.moveTo(x - w, y - bend * 0.4); c.quadraticCurveTo(x, y + bend, x + w, y - bend * 0.4); c.stroke();
};
const MOUTHS = [
  /* smile     */ (c, r, x, y) => curve(c, x, y, r * 0.27, r * 0.2, r * 0.09),
  /* flat      */ (c, r, x, y) => path(c, [[x - r * 0.22, y], [x + r * 0.22, y]], r * 0.09),
  /* gasp      */ (c, r, x, y) => { c.fillStyle = INK; c.beginPath(); c.ellipse(x, y + r * 0.03, r * 0.14, r * 0.18, 0, 0, TAU); c.fill(); },
  /* grin      */ (c, r, x, y) => {
    c.fillStyle = '#fff'; c.strokeStyle = INK; c.lineWidth = r * 0.07;
    c.beginPath(); c.roundRect(x - r * 0.33, y - r * 0.12, r * 0.66, r * 0.26, r * 0.12); c.fill(); c.stroke();
    path(c, [[x - r * 0.3, y + r * 0.01], [x + r * 0.3, y + r * 0.01]], r * 0.035);
    for (const k of [-0.15, 0, 0.15]) path(c, [[x + k * r, y - r * 0.1], [x + k * r, y + r * 0.12]], r * 0.035);
  },
  /* frown     */ (c, r, x, y) => curve(c, x, y + r * 0.06, r * 0.25, -r * 0.2, r * 0.09),
  /* buckteeth */ (c, r, x, y) => {
    c.fillStyle = '#fff'; c.strokeStyle = INK; c.lineWidth = r * 0.04;
    for (const s of [-1, 0]) { c.beginPath(); c.rect(x + s * r * 0.13, y, r * 0.13, r * 0.2); c.fill(); c.stroke(); }
    path(c, [[x - r * 0.25, y], [x + r * 0.25, y]], r * 0.09);
  },
  /* fangs     */ (c, r, x, y) => {
    c.fillStyle = '#fff';
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(x + s * r * 0.22, y); c.lineTo(x + s * r * 0.15, y + r * 0.22); c.lineTo(x + s * r * 0.07, y); c.fill(); }
    path(c, [[x - r * 0.3, y - r * 0.04], [x - r * 0.2, y], [x + r * 0.2, y], [x + r * 0.3, y - r * 0.04]], r * 0.09);
  },
  /* tongue    */ (c, r, x, y) => {
    c.fillStyle = '#ff5d73'; c.beginPath(); c.roundRect(x + r * 0.01, y, r * 0.19, r * 0.25, [0, 0, r * 0.1, r * 0.1]); c.fill();
    path(c, [[x - r * 0.24, y], [x + r * 0.26, y]], r * 0.09);
  },
  /* wobbly    */ (c, r, x, y) => path(c, [-0.3, -0.15, 0, 0.15, 0.3].map((k, i) => [x + k * r, y + (i % 2 ? -1 : 1) * r * 0.06]), r * 0.08),
  /* moustache */ (c, r, x, y) => {
    c.fillStyle = INK;
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(x, y - r * 0.12); c.quadraticCurveTo(x + s * r * 0.3, y - r * 0.2, x + s * r * 0.46, y + r * 0.06); c.quadraticCurveTo(x + s * r * 0.2, y + r * 0.1, x, y); c.fill(); }
    path(c, [[x - r * 0.1, y + r * 0.16], [x + r * 0.1, y + r * 0.16]], r * 0.06);
  },
];
export const STYLES = { eyes: EYES.length, mouths: MOUTHS.length };

/** Draw a face on a body of radius r centred on the origin. `mood`: 'hurt' or 'blink'. */
export function drawFace(c, r, aim, face, body, mood) {
  const ax = Math.cos(aim), ay = Math.sin(aim);
  const x = ax * r * 0.26, y = ay * r * 0.2 - r * 0.2;
  if (mood === 'hurt') {
    for (const s of [-1, 1]) path(c, [[x + s * r * 0.4, y - r * 0.15], [x + s * r * 0.16, y], [x + s * r * 0.4, y + r * 0.15]], r * 0.1);
    MOUTHS[2](c, r, x, y + r * 0.55);
    return;
  }
  // shades, eyepatch and cheerful eyes do not blink
  if (mood === 'blink' && ![6, 8, 9].includes(face.eyes)) {
    for (const s of face.eyes === 2 ? [0] : [-1, 1]) path(c, [[x + s * r * 0.27 - r * 0.15, y], [x + s * r * 0.27 + r * 0.15, y]], r * 0.09);
  } else (EYES[face.eyes] ?? EYES[0])(c, r, x, y, ax, ay, body);
  (MOUTHS[face.mouth] ?? MOUTHS[0])(c, r, x, y + r * 0.53);
}

/** A whole blob, for portraits and the intro. */
export function drawBlob(c, r, color, face, aim = 0, { gun = true, stride = 0, stretch = 0 } = {}) {
  drawHat(c, r, aim, face, 'back');
  c.globalAlpha = 0.75;
  dot(c, -r * 0.42 + stride * r * 0.35, r * 0.86, r * 0.24, color);
  dot(c, r * 0.42 - stride * r * 0.35, r * 0.86, r * 0.24, color);
  c.globalAlpha = 1;
  c.save(); c.scale(1 + stretch, 1 - stretch); dot(c, 0, 0, r * 0.96, color); c.restore();
  drawFace(c, r, aim, face, color);
  c.save(); c.scale(1 + stretch, 1 - stretch); drawHat(c, r, aim, face, 'front'); c.restore();
  if (!gun) return;
  c.save(); c.rotate(aim);
  c.fillStyle = '#eef3f2'; c.beginPath(); c.roundRect(r * 0.8, -r * 0.14, r * 0.95, r * 0.28, r * 0.08); c.fill();
  c.restore();
}
