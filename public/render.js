import { WORLD, TICK } from '/shared/physics.js';
import { EMOTES, EMOTE_SECONDS } from '/shared/emotes.js';
import { drawBlob, drawFace } from './faces.js';
import { drawHat, hatHeight } from './hats.js';
import { drawPotgFrame, drawPotgTitle } from './potg.js';
import { drawIntro } from './intro.js';
import { chainLine } from '/shared/slab.js';
import { hazardAt, solidsAt, windAt } from '/shared/world.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const view = { s: 1, x: 0, y: 0 };
let beams = [], particles = [], rings = [], texts = [], shake = 0;
const emotes = new Map();      // player id -> { n, t }
const flash = new Map();       // player id -> seconds of white flash left
const TAU = Math.PI * 2;

export function screenToWorld(px, py) { return { x: (px - view.x) / view.s, y: (py - view.y) / view.s }; }

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2), w = innerWidth, h = innerHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  view.s = Math.min(w / WORLD.w, h / WORLD.h);
  view.x = (w - WORLD.w * view.s) / 2;
  view.y = (h - WORLD.h * view.s) / 2;
  return dpr;
}

function burst(x, y, color, n, speed, { angle, spread = Math.PI, size = 5, life = 0.5 } = {}) {
  for (let i = 0; i < n && particles.length < 700; i++) {
    const a = (angle ?? 0) + (Math.random() - 0.5) * 2 * spread, v = speed * (0.3 + Math.random());
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: size * (0.5 + Math.random()), t: life * (0.6 + Math.random() * 0.6), life, color });
  }
}
const kick = (n) => { if (!calm.matches) shake = Math.min(26, shake + n); };

export function effect(e, player) {
  const c = player?.color ?? '#fff';
  switch (e.k) {
    case 'emote': emotes.set(e.i, { n: e.n, t: EMOTE_SECONDS }); break;
    case 'shot': burst(e.x + Math.cos(e.a) * 38, e.y + Math.sin(e.a) * 38, '#ffe9b8', 5, 260, { angle: e.a, spread: 0.5, life: 0.16 }); break;
    case 'tick': burst(e.x, e.y, e.c, 5, 170, { size: 3, life: 0.25 }); break;
    case 'hit':
      burst(e.x, e.y, c, 14, 380, { angle: e.a, spread: 0.9 });
      flash.set(e.i, 0.1); kick(3 + Math.min(12, e.d / 10));
      texts.push({ x: e.x, y: e.y - 30, text: e.d, t: 0.8, color: '#fff' });
      break;
    case 'reflect': burst(e.x, e.y, '#fff', 12, 420, { size: 4, life: 0.3 }); rings.push({ x: e.x, y: e.y, r: 50, t: 0.25, life: 0.25, color: '#fff' }); kick(4); break;
    case 'boom': burst(e.x, e.y, '#ffb35c', 26, e.r * 4, { size: 8, life: 0.4 }); rings.push({ x: e.x, y: e.y, r: e.r, t: 0.3, life: 0.3, color: '#ffd9a0', fill: true }); kick(8); break;
    case 'die': burst(e.x, e.y, c, 60, 620, { size: 9, life: 0.9 }); rings.push({ x: e.x, y: e.y, r: 160, t: 0.4, life: 0.4, color: c }); kick(18); break;
    case 'pit': burst(e.x, e.y ?? WORLD.h, '#ff6a5e', 24, 700, { angle: -Math.PI / 2, spread: 0.5 }); kick(6); break;
    case 'roof': burst(e.x, 4, '#ff6a5e', 24, 600, { angle: Math.PI / 2, spread: 0.7 }); kick(6); break;
    case 'hurt':
      burst(e.x, e.y, c, 18, 420); flash.set(e.i, 0.12); kick(8);
      texts.push({ x: e.x, y: e.y - 30, text: e.d, t: 0.8, color: '#ffb0a8' });
      break;
    case 'ping': burst(e.x, e.y, '#ffd23f', 6, 240, { size: 3, life: 0.25 }); rings.push({ x: e.x, y: e.y, r: 26, t: 0.18, life: 0.18, color: '#ffd23f' }); break;
    case 'bump': rings.push({ x: e.x, y: e.y, r: 60, t: 0.25, life: 0.25, color: '#ffd23f' }); kick(3); break;
    case 'chain': burst(e.x, e.y, '#ffe9b8', 8, 260, { size: 3, life: 0.25 }); break;
    case 'snap': for (let f = 0; f <= 1; f += 0.05) burst(e.x + (e.x2 - e.x) * f, e.y + (e.y2 - e.y) * f, '#c9d3d6', 1, 200, { size: 5, life: 0.8 }); kick(4); break;
    case 'slam': burst(e.x, e.y, '#d8cfc4', 20, Math.min(420, e.d * 0.6), { angle: -Math.PI / 2, spread: 1.4, life: 0.5 }); kick(Math.min(14, e.d / 60)); break;
    case 'smash':
      for (let i = 0; i < 26; i++) burst(e.x + Math.random() * e.w, e.y + Math.random() * e.h, i % 3 ? '#c98a5e' : '#8a5638', 1, 340, { size: 8, life: 0.8 });
      kick(7); break;
    case 'press': rings.push({ x: e.x, y: e.y - 6, r: 60, t: 0.35, life: 0.35, color: buttonColor(e.n) }); break;
    case 'freeze': burst(e.x, e.y, '#c8f1ff', 26, 300, { size: 5, life: 0.6 }); kick(6); break;
    case 'beam': beams.push({ x: e.x, r: e.r, t: 0.35 }); kick(12); break;
    case 'mythic': kick(12); break;
    case 'heal': burst(e.x, e.y, '#b6e04b', 10, 160, { life: 0.5, size: 4 }); break;
    case 'revive': rings.push({ x: e.x, y: e.y, r: 120, t: 0.5, life: 0.5, color: '#ffd23f' }); burst(e.x, e.y, '#ffd23f', 30, 400); break;
    case 'blink': burst(e.x, e.y, c, 18, 200, { life: 0.35 }); break;
  }
}
export function clearEffects() { beams = []; particles = []; rings = []; texts = []; flash.clear(); emotes.clear(); }

const BUTTON_COLORS = ['#ffd23f', '#5fe0c0', '#ff7ad0', '#8fb8ff'];
const buttonColor = (i) => BUTTON_COLORS[i % BUTTON_COLORS.length];

const circle = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); };

function drawPlayer(p, info, isMe) {
  const r = info.stats.size, c = info.color;
  const stretch = Math.max(-0.16, Math.min(0.2, Math.abs(p.vy) / 4200 - Math.abs(p.vx) / 7000));
  ctx.save();
  ctx.translate(p.x, p.y);
  if (p.fx & 8) {   // burning as a sun
    const g = ctx.createRadialGradient(0, 0, r, 0, 0, 165);
    g.addColorStop(0, '#fff3b0'); g.addColorStop(0.35, '#ffb03ab0'); g.addColorStop(1, '#ff6a1f00');
    ctx.fillStyle = g; circle(0, 0, 165); ctx.fill();
  }

  ctx.save(); ctx.scale(1 - stretch, 1 + stretch); drawHat(ctx, r, p.a, info.face, 'back'); ctx.restore();

  // feet
  const stride = Math.abs(p.vy) < 40 ? Math.sin(p.x / 14) * Math.min(1, Math.abs(p.vx) / 200) : 0.6;
  ctx.fillStyle = c;
  ctx.globalAlpha = 0.75;
  circle(-r * 0.42 + stride * 7, r * 0.86, r * 0.24); ctx.fill();
  circle(r * 0.42 - stride * 7, r * 0.86, r * 0.24); ctx.fill();
  ctx.globalAlpha = 1;

  // body
  ctx.save();
  ctx.scale(1 - stretch, 1 + stretch);
  ctx.fillStyle = flash.has(p.i) ? '#fff' : c;
  circle(0, 0, r * 0.96); ctx.fill();
  if (p.fx & 1) { ctx.fillStyle = '#5fae2b88'; circle(0, 0, r * 0.96); ctx.fill(); }
  if (p.fx & 2) { ctx.fillStyle = '#9fe4ff88'; circle(0, 0, r * 0.96); ctx.fill(); }
  ctx.restore();

  // the face follows the aim
  const blink = (performance.now() / 1000 + p.i * 1.7) % 4.3 < 0.13;
  const mood = EMOTES[emotes.get(p.i)?.n];
  drawFace(ctx, r, p.a, mood ?? info.face, c, flash.has(p.i) ? 'hurt' : (blink && !mood) || p.fx & 4 ? 'blink' : '');

  ctx.save(); ctx.scale(1 - stretch, 1 + stretch); drawHat(ctx, r, p.a, info.face, 'front'); ctx.restore();

  // gun
  ctx.rotate(p.a);
  const gun = 4 + Math.min(7, info.stats.bulletSize * 0.5);
  ctx.fillStyle = '#eef3f2';
  ctx.beginPath(); ctx.roundRect(r * 0.75, -gun / 2, r * 0.5 + 12, gun, 2); ctx.fill();
  ctx.rotate(-p.a);

  if (p.fx & 4) {
    ctx.fillStyle = '#bfeeffb0'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4, 6); ctx.fill(); ctx.stroke();
  }
  if (p.s) {
    const R = r + info.stats.shieldRadius;
    ctx.fillStyle = '#ffffff2e'; circle(0, 0, R); ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = '#fff'; ctx.stroke();
  }

  // health bar, with shield readiness beneath it
  const w = 58, y = -r - 24 - hatHeight(info.face, r) * 0.9, hp = Math.max(0, p.h / info.stats.maxHp);
  ctx.fillStyle = '#0009'; ctx.fillRect(-w / 2 - 2, y - 2, w + 4, 11);
  ctx.fillStyle = hp > 0.3 ? c : '#ff6a5e'; ctx.fillRect(-w / 2, y, w * hp, 7);
  ctx.fillStyle = p.c > 0 ? '#ffffff70' : '#fff'; ctx.fillRect(-w / 2, y + 11, w * (1 - p.c), 3);
  ctx.textAlign = 'center';
  ctx.font = '600 15px Bahnschrift, "Trebuchet MS", sans-serif';
  ctx.fillStyle = isMe ? '#fff' : '#d5dfe0';
  ctx.fillText(info.name, 0, y - 8);
  if (p.ally) {   // a marker that does not rely on colour
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#0009'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-9, y - 38); ctx.lineTo(9, y - 38); ctx.lineTo(0, y - 27); ctx.closePath(); ctx.stroke(); ctx.fill();
  }
  ctx.restore();
}

/** Speech bubble with a face, above the player or below them when they are near the roof. */
function drawEmote(p, { n, t }) {
  const e = EMOTES[n], r = p.info.stats.size, pop = calm.matches ? 1 : Math.min(1, (EMOTE_SECONDS - t) / 0.12), below = p.y < 170;
  ctx.save();
  ctx.translate(p.x, below ? p.y + r + 46 : p.y - r - 86 - hatHeight(p.info.face, r) * 0.9);
  ctx.scale(pop, pop);
  ctx.globalAlpha = Math.min(1, t * 5);
  ctx.font = '700 22px Bahnschrift, "Trebuchet MS", sans-serif';
  const tw = ctx.measureText(e.text).width, w = tw + 66;
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.roundRect(-w / 2, -24, w, 48, 24); ctx.fill();
  const s = below ? -1 : 1;
  ctx.beginPath(); ctx.moveTo(-9, 22 * s); ctx.lineTo(9, 22 * s); ctx.lineTo(0, 35 * s); ctx.fill();
  ctx.textAlign = 'left'; ctx.fillStyle = '#10171c'; ctx.fillText(e.text, -w / 2 + 50, 8);
  ctx.translate(-w / 2 + 26, -1);
  drawBlob(ctx, 17, p.info.color, { ...e, hat: p.info.face.hat }, 0.15, { gun: false });
  ctx.restore();
}

function drawAim(me, info, mouse) {
  const { ammo } = info.stats;
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
  circle(mouse.x, mouse.y, 13); ctx.globalAlpha = me.r < 1 && me.m === 0 ? 0.3 : 0.95; ctx.stroke();
  ctx.globalAlpha = 1;
  if (me.r < 1) { ctx.beginPath(); ctx.arc(mouse.x, mouse.y, 19, -Math.PI / 2, -Math.PI / 2 + TAU * me.r); ctx.stroke(); }
  if (ammo <= 14) {
    for (let i = 0; i < ammo; i++) {
      ctx.fillStyle = i < me.m ? '#fff' : '#ffffff40';
      circle(mouse.x + (i - (ammo - 1) / 2) * 10, mouse.y + 32, 3.6); ctx.fill();
    }
  } else {
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = '600 16px Bahnschrift, sans-serif';
    ctx.fillText(`${me.m}/${ammo}`, mouse.x, mouse.y + 40);
  }
}

/** A chain from (x, y) to (x2, y2) in the current stroke. */
function links(x, y, x2, y2, size = 1) {
  const dx = x2 - x, dy = y2 - y, len = Math.hypot(dx, dy), angle = Math.atan2(dy, dx) + Math.PI / 2;
  for (let d = 9 * size, n = 0; d < len + 9 * size; d += 18 * size, n++) {
    ctx.beginPath(); ctx.ellipse(x + dx / len * d, y + dy / len * d, (n % 2 ? 2 : 5) * size, 10 * size, angle, 0, TAU); ctx.stroke();
  }
}

function drawWorld({ map, solids, time = 0, chains = [], walls = [], pressed = [], barrels = [], balls = [], turns = [] }, hue) {
  solids ??= solidsAt(map, 0);
  const secs = time * TICK;

  for (const [i, f] of map.hazards.entries()) {
    if (f.type !== 'fan') continue;
    ctx.fillStyle = '#ffffff0d'; ctx.fillRect(f.x, f.y, f.w, f.h);
    const k = windAt(f, time, turns[i]), knob = map.buttons.findIndex((b) => b.does === 'wind' && b.target.includes(i));
    if (knob >= 0) {   // edged in its button's colour
      ctx.strokeStyle = buttonColor(knob); ctx.globalAlpha = 0.3; ctx.lineWidth = 3; ctx.setLineDash([14, 12]);
      ctx.strokeRect(f.x, f.y, f.w, f.h); ctx.setLineDash([]);
    }
    ctx.globalAlpha = Math.min(1, Math.abs(k));
    ctx.strokeStyle = '#ffffff50'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    const speed = Math.hypot(...f.blow), ux = f.blow[0] / speed * Math.sign(k), uy = f.blow[1] / speed * Math.sign(k);
    const span = Math.abs(ux) * f.w + Math.abs(uy) * f.h, side = Math.abs(uy) * f.w + Math.abs(ux) * f.h;
    const n = Math.round(f.w * f.h / 6500);
    for (let i = 0; i < n; i++) {   // streaks drifting downwind
      const u = ((i * 0.7549 + secs * speed / span * 0.8) % 1) * span - span / 2, v = ((i * 0.5698) % 1 - 0.5) * side * 0.86;
      const x = f.x + f.w / 2 + ux * u - uy * v, y = f.y + f.h / 2 + uy * u + ux * v;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - ux * 24, y - uy * 24); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // rails show where moving things go
  ctx.strokeStyle = `hsl(${hue} 20% 28%)`; ctx.lineWidth = 6; ctx.lineCap = 'round';
  for (const o of [...map.movers, ...map.hazards]) {
    if (!o.to || o.mode === 'piston') continue;
    const cx = (o.w ?? 0) / 2, cy = (o.h ?? 0) / 2;
    ctx.beginPath(); ctx.moveTo(o.x + cx, o.y + cy); ctx.lineTo(o.to[0] + cx, o.to[1] + cy); ctx.stroke();
  }

  // saws sit behind terrain, so floor saws look half sunk
  for (const h of map.hazards) {
    if (h.type !== 'saw') continue;
    const at = hazardAt(h, time);
    ctx.save(); ctx.translate(at.x, at.y); ctx.rotate(secs * 9);
    ctx.fillStyle = '#e4eaec'; ctx.beginPath();
    for (let i = 0; i < 24; i++) { const a = i / 24 * TAU, q = i % 2 ? h.r * 0.8 : h.r + 4; ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
    ctx.fill();
    ctx.fillStyle = '#ff6a5e'; circle(0, 0, h.r * 0.38); ctx.fill();
    ctx.restore();
  }

  map.hanging.forEach((h, i) => {
    h.chains.forEach((_, c) => {
      const f = (chains[i]?.[c] ?? h.chainHp) / h.chainHp;
      if (f <= 0) return;
      ctx.strokeStyle = f > 0.6 ? '#c9d3d6' : '#ff9a6b';
      ctx.lineWidth = 3;
      const l = chainLine(map, i, c, solids);
      links(l.bx, l.by, l.ax, l.ay);
    });
  });

  const fixed = map.solids.length, moving = fixed + map.movers.length, slabs = moving + map.hanging.length;
  // A stripe in the button's colour shows what it controls.
  const stripe = (does, target) => { const i = map.buttons.findIndex((b) => b.does === does && b.target === target); return i < 0 ? null : buttonColor(i); };
  // movers first, so pistons slide out from inside the walls
  for (const i of [...solids.keys()].sort((a, b) => (a < fixed) - (b < fixed))) {
    const s = solids[i];
    if (s.gone) continue;
    if (i < fixed) {
      const h = s.h;
      ctx.fillStyle = `hsl(${hue} 24% 36%)`; ctx.fillRect(s.x, s.y, s.w, h);
      ctx.fillStyle = `hsl(${hue} 38% 62%)`; ctx.fillRect(s.x, s.y, s.w, 5);
    } else if (i < moving) {
      const piston = map.movers[i - fixed].mode === 'piston';
      ctx.fillStyle = piston ? '#d9a53a' : `hsl(${hue} 30% 50%)`; ctx.fillRect(s.x, s.y, s.w, s.h);
      ctx.fillStyle = piston ? '#ffd97a' : stripe('move', i - fixed) ?? `hsl(${hue} 55% 78%)`; ctx.fillRect(s.x, s.y, s.w, 5);
    } else if (i >= slabs) drawWall(s, (walls[i - slabs] ?? s.hp) / s.hp);
    else {
      ctx.save();
      ctx.transform(s.c, s.s, -s.s, s.c, s.cx, s.cy);
      ctx.fillStyle = '#8b7763'; ctx.fillRect(-s.hw, -s.hh, s.hw * 2, s.hh * 2);
      ctx.fillStyle = stripe('drop', i - moving) ?? '#c9b39a'; ctx.fillRect(-s.hw, -s.hh, s.hw * 2, 5);
      ctx.restore();
    }
  }

  map.buttons.forEach((b, i) => {
    const down = pressed[i] >= 0 && (time - pressed[i]) * TICK < b.cooldown, h = down ? 4 : b.h, c = buttonColor(map.buttons.findIndex((o) => o === b || (b.target !== undefined && o.does === b.does && String(o.target) === String(b.target))));
    ctx.fillStyle = '#1b2328'; ctx.fillRect(b.x - 5, b.y - 4, b.w + 10, 4);
    ctx.globalAlpha = down ? 0.45 : 1;
    ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(b.x, b.y - h - 2, b.w, h + 2, [5, 5, 0, 0]); ctx.fill();
    ctx.globalAlpha = 1;
    if (b.does !== 'cannon') return;
    ctx.save(); ctx.translate(...b.from); ctx.rotate(Math.atan2(b.to[1] - b.from[1], b.to[0] - b.from[0]));
    ctx.fillStyle = '#48545a'; ctx.fillRect(-10, -13, 48, 26);
    ctx.fillStyle = c; ctx.fillRect(30, -15, 8, 30);
    ctx.fillStyle = '#6a787f'; circle(0, 0, 20); ctx.fill();
    ctx.restore();
  });
  for (const b of barrels) drawBarrel(b, secs);

  for (const h of map.hazards) {
    if (h.type === 'spikes') {
      const n = Math.max(1, Math.round(h.w / 20)), w = h.w / n;
      ctx.fillStyle = '#e4eaec'; ctx.beginPath();
      for (let i = 0; i < n; i++) { ctx.moveTo(h.x + i * w, h.y + h.h); ctx.lineTo(h.x + (i + 0.5) * w, h.y - 4); ctx.lineTo(h.x + (i + 1) * w, h.y + h.h); }
      ctx.fill();
    } else if (h.type === 'bumper') {
      const at = hazardAt(h, time);
      ctx.fillStyle = '#ffd23f'; circle(at.x, at.y, h.r); ctx.fill();
      ctx.fillStyle = '#7a5a00'; circle(at.x, at.y, h.r * 0.72); ctx.fill();
      ctx.fillStyle = '#ffe48a'; circle(at.x, at.y, h.r * 0.42); ctx.fill();
    } else if (h.type === 'ball') {
      const ball = balls[map.hazards.indexOf(h)] || [h.chainHp];
      if (!ball[0] && ball.length < 3) continue;   // lost to the pit
      const at = ball[0] ? hazardAt(h, time) : { x: ball[1], y: ball[2] };
      if (ball[0]) {
        ctx.strokeStyle = ball[0] / h.chainHp > 0.6 ? '#c9d3d6' : '#ff9a6b'; ctx.lineWidth = 4;
        links(at.x, at.y, h.x, h.y, 1.3);
      }
      ctx.fillStyle = '#5a666c'; circle(at.x, at.y, h.r); ctx.fill();
      ctx.lineWidth = 5; ctx.strokeStyle = stripe('release', map.hazards.indexOf(h)) ?? '#ff6a5e'; circle(at.x, at.y, h.r - 3); ctx.stroke();
      const roll = ball[0] ? 0 : at.x / h.r;   // rivets show it rolling
      ctx.fillStyle = '#8b989e'; for (let k = 0; k < 5; k++) { circle(at.x + Math.cos(roll + k * TAU / 5) * h.r * 0.6, at.y + Math.sin(roll + k * TAU / 5) * h.r * 0.6, h.r * 0.09); ctx.fill(); }
    }
  }
}

/** `f` is the health left, 1 to 0. Cracks spread as it drops. */
function drawWall(s, f) {
  ctx.fillStyle = '#a8674a'; ctx.fillRect(s.x, s.y, s.w, s.h);
  ctx.save(); ctx.beginPath(); ctx.rect(s.x, s.y, s.w, s.h); ctx.clip();
  ctx.strokeStyle = '#6e3f2c'; ctx.lineWidth = 2; ctx.lineCap = 'butt';
  for (let y = s.y, row = 0; y < s.y + s.h; y += 15, row++) {   // bricks
    ctx.beginPath(); ctx.moveTo(s.x, y); ctx.lineTo(s.x + s.w, y); ctx.stroke();
    for (let x = s.x + (row % 2 ? 10 : 22); x < s.x + s.w; x += 24) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 15); ctx.stroke(); }
  }
  const n = Math.ceil((1 - f) * 7);
  ctx.strokeStyle = '#1d0f0a'; ctx.lineWidth = 3;
  for (let i = 0; i < n; i++) {
    let x = s.x + s.w / 2, y = s.y + s.h * ((i * 0.618 + 0.3) % 1);
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 3; k++) { x += (i % 2 ? 1 : -1) * s.w * 0.22; y += Math.sin(i * 5 + k * 2.4) * 16; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  ctx.restore();
}

function drawBarrel({ x, y, lit }, secs) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = lit && Math.sin(secs * 60) > 0 ? '#fff' : '#d8432f';
  ctx.beginPath(); ctx.roundRect(-16, -20, 32, 40, 5); ctx.fill();
  ctx.fillStyle = '#8f2417'; ctx.fillRect(-17, -12, 34, 4); ctx.fillRect(-17, 9, 34, 4);
  ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(8, 7); ctx.lineTo(-8, 7); ctx.fill();
  ctx.fillStyle = '#2b1a08'; ctx.fillRect(-1.3, -2.5, 2.6, 5); ctx.fillRect(-1.3, 3.6, 2.6, 2);
  ctx.restore();
}

/** Coatings on the ground, drawn around the middle of their surface. */
const PATCHES = {
  ice(r) {
    ctx.fillStyle = '#c9f3ff'; ctx.beginPath(); ctx.roundRect(-r, -4, r * 2, 9, 4); ctx.fill();
    ctx.fillStyle = '#ffffff'; for (let x = -r + 12; x < r - 14; x += 34) ctx.fillRect(x, -2, 14, 2);
  },
  tar(r, secs) {
    ctx.fillStyle = '#15100f'; ctx.beginPath(); ctx.roundRect(-r, -5, r * 2, 11, 5); ctx.fill();
    ctx.fillStyle = '#4a3d3a';
    for (let i = 0; i < 4; i++) { const f = (secs * 0.7 + i * 0.27) % 1; circle(-r * 0.7 + i * r * 0.46, -4, 5 * Math.sin(f * Math.PI)); ctx.fill(); }
  },
  fire(r, secs, at) {
    for (const [c, k] of [['#ff6a1f', 1], ['#ffd35c', 0.55]]) {
      ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(-r, 3);
      for (let x = -r; x < r; x += 16) { const h = (18 + 11 * Math.sin(secs * 13 + (x + at) * 1.7)) * k; ctx.lineTo(x + 8, -h); ctx.lineTo(Math.min(r, x + 16), 0); }
      ctx.lineTo(r, 3); ctx.fill();
    }
  },
  spring(r) {
    ctx.strokeStyle = '#aab6bb'; ctx.lineWidth = 3; ctx.beginPath();
    for (let i = 0; i <= 6; i++) ctx.lineTo((i % 2 ? 1 : -1) * r * 0.45, -i * 2.2);
    ctx.stroke();
    ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.roundRect(-r, -20, r * 2, 7, 3); ctx.fill();
  },
};

function drawZones({ zones = [], players, time = 0 }) {
  const secs = time * TICK;
  for (const z of zones) {
    if (z[0] === 'bee') {
      const p = players.find((o) => o.i === z[2]);
      if (!p?.al) continue;
      const a = z[1] + secs * 3, d = p.info.stats.size + 38;
      ctx.fillStyle = p.info.color; circle(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 7); ctx.fill();
      ctx.fillStyle = '#fff'; circle(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 3); ctx.fill();
      continue;
    }
    if (z[0] === 'thruster') {
      const p = players.find((o) => o.i === z[2]), to = players.find((o) => o.i === z[3]);
      if (!p?.al) continue;
      const R = p.info.stats.size;
      if (to) {   // harpoon line
        ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = '#d9e2e4';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(to.x, to.y); ctx.stroke();
        continue;
      }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(z[1]);
      const jet = R + 26 + Math.sin(secs * 70) * 8;
      for (const [len, w, c] of [[jet, 11, '#ff7a2f'], [jet * 0.8, 6, '#ffe08a']]) {
        ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(-R, -w); ctx.lineTo(-R - len, 0); ctx.lineTo(-R, w); ctx.fill();
      }
      ctx.fillStyle = '#c3ccd0'; ctx.beginPath(); ctx.roundRect(-R - 8, -11, 22, 22, 5); ctx.fill();
      ctx.fillStyle = '#d8432f'; ctx.fillRect(-R + 6, -11, 5, 22);
      ctx.restore();
      continue;
    }
    const [type, x, y, r, t, color = '#fff', tilt = 0] = z;
    if (PATCHES[type]) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(tilt); ctx.globalAlpha = Math.min(1, t * 1.5);
      PATCHES[type](r, secs, x);
      ctx.restore();
      continue;
    }
    if (type === 'sticky') {
      ctx.fillStyle = color; circle(x, y, 9); ctx.fill();
      ctx.fillStyle = Math.sin((1 - t) ** 2 * 60) > 0 ? '#fff' : '#ff3b2f'; circle(x, y, 5); ctx.fill();
    } else if (type === 'mine') {
      ctx.fillStyle = '#2b363c'; circle(x, y, 11); ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = color; ctx.stroke();
      ctx.fillStyle = Math.sin(secs * 9) > 0 ? '#ff6a5e' : '#5a2622'; circle(x, y, 4); ctx.fill();
    } else if (type === 'hole') {
      ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        const f = 1 - ((secs * 1.3 + i / 4) % 1);
        ctx.globalAlpha = 0.5 * (1 - f); ctx.strokeStyle = color; circle(x, y, r + f * 330); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#000'; circle(x, y, r * (1 + 0.06 * Math.sin(secs * 20))); ctx.fill();
      ctx.lineWidth = 5; ctx.strokeStyle = color; ctx.stroke();
    } else if (type === 'meteor') {
      ctx.setLineDash([12, 10]); ctx.lineWidth = 3; ctx.strokeStyle = '#ff8a4a'; circle(x, y, r * 0.8); ctx.stroke(); ctx.setLineDash([]);
      const h = t * 1400;
      ctx.lineCap = 'round'; ctx.lineWidth = 30; ctx.strokeStyle = '#ff8a4a70';
      ctx.beginPath(); ctx.moveTo(x, y - h); ctx.lineTo(x + 40, y - h - 170); ctx.stroke();
      ctx.fillStyle = '#ffd9a0'; circle(x, y - h, 22); ctx.fill();
    } else if (type === 'beam') {
      ctx.fillStyle = color; ctx.globalAlpha = 0.12 + 0.2 * Math.max(0, 1 - t / 0.75); ctx.fillRect(x - r, 0, r * 2, WORLD.h);
      ctx.globalAlpha = 1; ctx.fillRect(x - 1.5, 0, 3, WORLD.h);
    } else {   // anything on a fuse
      ctx.lineWidth = 3; ctx.strokeStyle = color; ctx.globalAlpha = 0.7;
      circle(x, y, r * Math.max(0.05, 1 - t)); ctx.stroke();
      ctx.globalAlpha = 0.12; ctx.fillStyle = color; circle(x, y, r); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
}

/** Warning stripes along the top edge, with the same red glow as the pit. */
function drawRoof() {
  const g = ctx.createLinearGradient(0, 0, 0, 50);
  g.addColorStop(0, '#ff6a5e66'); g.addColorStop(1, '#ff6a5e00');
  ctx.fillStyle = g; ctx.fillRect(0, 0, WORLD.w, 50);
  ctx.save(); ctx.beginPath(); ctx.rect(0, -12, WORLD.w, 20); ctx.clip();
  ctx.fillStyle = '#ffb35c'; ctx.fillRect(0, -12, WORLD.w, 20);
  ctx.fillStyle = '#2a1512'; ctx.beginPath();
  for (let x = -20; x < WORLD.w + 20; x += 40) { ctx.moveTo(x, 8); ctx.lineTo(x + 20, -12); ctx.lineTo(x + 40, -12); ctx.lineTo(x + 20, 8); }
  ctx.fill(); ctx.restore();
}

/** The opening titles, `t` seconds in. */
export function drawTitles(intro, players, t) {
  const dpr = resize();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawIntro(ctx, innerWidth, innerHeight, intro, players, t, calm.matches);
}

/** The Play of the Game titles, `t` seconds in. */
export function drawPotg(star, label, t) {
  const dpr = resize();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawPotgTitle(ctx, innerWidth, innerHeight, star, label, t, calm.matches);
}

/** scene: { map, players: [{...snapshot, info}], bullets, meId, mouse } */
export function draw(scene, dt) {
  const dpr = resize();
  const hue = scene.map?.hue ?? 200;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = `hsl(${hue} 30% 13%)`;
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  shake *= Math.exp(-dt * 11);
  ctx.translate(view.x + (Math.random() - 0.5) * shake * view.s, view.y + (Math.random() - 0.5) * shake * view.s);
  ctx.scale(view.s, view.s);
  if (scene.cam && !calm.matches) {   // kill cam
    ctx.translate(WORLD.w / 2, WORLD.h / 2); ctx.scale(scene.cam.zoom, scene.cam.zoom); ctx.translate(-scene.cam.x, -scene.cam.y);
  }

  // backdrop: big soft shapes, so motion has something to read against
  ctx.fillStyle = `hsl(${hue} 30% 16.5%)`;
  circle(350, 380, 330); ctx.fill();
  circle(1290, 250, 230); ctx.fill();
  circle(980, 860, 370); ctx.fill();

  if (scene.map) {
    // the pit
    const pit = scene.pitY ?? WORLD.h, risen = pit < WORLD.h;
    const g = ctx.createLinearGradient(0, pit - 60, 0, pit);
    g.addColorStop(0, '#ff6a5e00'); g.addColorStop(1, '#ff6a5e66');
    ctx.fillStyle = g; ctx.fillRect(0, pit - 60, WORLD.w, 60);
    drawWorld(scene, hue);
    drawRoof();
    if (risen) {
      const wave = (x) => pit + Math.sin(x / 70 + scene.time / 22) * 5;
      ctx.beginPath(); ctx.moveTo(-600, WORLD.h + 400);
      for (let x = -600; x <= WORLD.w + 600; x += 20) ctx.lineTo(x, wave(x));
      ctx.lineTo(WORLD.w + 600, WORLD.h + 400);
      ctx.fillStyle = '#d8402fd9'; ctx.fill();
      ctx.beginPath(); for (let x = -600; x <= WORLD.w + 600; x += 20) ctx.lineTo(x, wave(x));
      ctx.lineWidth = 6; ctx.strokeStyle = '#ffb27a'; ctx.stroke();
    }
  }

  for (const [id, t] of flash) t - dt <= 0 ? flash.delete(id) : flash.set(id, t - dt);

  drawZones(scene);
  beams = beams.filter((b) => (b.t -= dt) > 0);
  for (const b of beams) {
    const w = b.r * Math.min(1, b.t / 0.2);
    ctx.fillStyle = '#ffffffd0'; ctx.fillRect(b.x - w, -400, w * 2, WORLD.h + 800);
  }

  for (const b of scene.bullets) {
    const v = Math.hypot(b.vx, b.vy) || 1, len = Math.min(70, v * 0.045);
    ctx.lineCap = 'round';
    ctx.strokeStyle = b.color; ctx.globalAlpha = 0.45; ctx.lineWidth = b.r * 1.5;
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx / v * len, b.y - b.vy / v * len); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = b.color; circle(b.x, b.y, b.r + 1.5); ctx.fill();
    ctx.fillStyle = '#fff'; circle(b.x, b.y, b.r * 0.6); ctx.fill();
  }

  for (const p of scene.players) {
    if (!p.al) continue;
    drawPlayer(p, p.info, p.i === scene.meId);
  }

  for (const [id, e] of emotes) {
    if ((e.t -= dt) <= 0) { emotes.delete(id); continue; }
    const p = scene.players.find((o) => o.i === id);
    if (p?.al) drawEmote(p, e);
  }

  particles = particles.filter((p) => (p.t -= dt) > 0);
  for (const p of particles) {
    p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    ctx.globalAlpha = Math.min(1, p.t / p.life * 1.5);
    ctx.fillStyle = p.color; circle(p.x, p.y, p.r * Math.min(1, p.t / p.life + 0.2)); ctx.fill();
  }
  rings = rings.filter((r) => (r.t -= dt) > 0);
  for (const r of rings) {
    const f = r.t / r.life;
    ctx.globalAlpha = f; ctx.strokeStyle = r.color; ctx.lineWidth = 10 * f + 1;
    circle(r.x, r.y, r.r * (1 - f * f * 0.7)); ctx.stroke();
    if (r.fill) { ctx.globalAlpha = f * 0.35; ctx.fillStyle = r.color; ctx.fill(); }
  }
  texts = texts.filter((t) => (t.t -= dt) > 0);
  ctx.textAlign = 'center'; ctx.font = '700 24px Bahnschrift, "Trebuchet MS", sans-serif';
  for (const t of texts) {
    t.y -= 46 * dt; ctx.globalAlpha = Math.min(1, t.t * 3);
    ctx.lineWidth = 4; ctx.strokeStyle = '#000a'; ctx.strokeText(t.text, t.x, t.y);
    ctx.fillStyle = t.color; ctx.fillText(t.text, t.x, t.y);
  }
  ctx.globalAlpha = 1;

  const me = scene.players.find((p) => p.i === scene.meId);
  if (me?.al && scene.playing) drawAim(me, me.info, scene.mouse);
  if (scene.star) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPotgFrame(ctx, innerWidth, innerHeight, scene.star, scene.label, scene.t, scene, calm.matches);
  } else if (scene.cam) {   // letterbox
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bar = innerHeight * 0.09, size = Math.max(14, bar * 0.36);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, innerWidth, bar); ctx.fillRect(0, innerHeight - bar, innerWidth, bar);
    ctx.fillStyle = '#ff5a4d'; circle(bar * 0.6, bar / 2, size * 0.32); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.font = `700 ${size}px Bahnschrift, "Trebuchet MS", sans-serif`;
    ctx.fillText('REPLAY', bar * 0.6 + size * 0.7, bar / 2 + size * 0.35);
  }
}
