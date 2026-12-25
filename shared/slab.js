// Rigid-body motion for a platform on chains. Shots only decide WHEN chains
// break, so motion after a break is always the same and can be worked out once
// and replayed. It uses only + - * / and sqrt, which every JS engine rounds
// identically, so server and browsers get the same swing to the last bit.

import { TICK, WORLD } from './physics.js';

const SUB = 8;                 // solver steps per tick
const H = TICK / SUB;
const GRAVITY = 1700;
const DRAG = 1 - 0.3 * H, SPIN_DRAG = 1 - 0.45 * H;
const FRICTION = 0.06;
const BOUNCE = 0.15;
const MAX_TICKS = 3600;

const turn = (b, d) => {
  const c = b.c - b.s * d, s = b.s + b.c * d, n = Math.sqrt(c * c + s * s);
  b.c = c / n;
  b.s = s / n;
};

/** Move the body so the point at offset (rx, ry) shifts by `depth` along (nx, ny). */
function nudge(b, inertia, rx, ry, nx, ny, depth) {
  const arm = rx * ny - ry * nx;
  const k = depth / (1 + arm * arm / inertia);
  b.x += nx * k;
  b.y += ny * k;
  turn(b, k * arm / inertia);
}

function touch(b, hw, hh, solids, out) {
  const reach = hw + hh;
  for (const o of solids) {
    if (o.x > b.x + reach || o.x + o.w < b.x - reach || o.y > b.y + reach || o.y + o.h < b.y - reach) continue;
    // our corners inside the terrain
    for (const [lx, ly] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
      const rx = lx * b.c - ly * b.s, ry = lx * b.s + ly * b.c, x = b.x + rx, y = b.y + ry;
      const l = x - o.x, r = o.x + o.w - x, t = y - o.y, d = o.y + o.h - y;
      if (l <= 0 || r <= 0 || t <= 0 || d <= 0) continue;
      const m = Math.min(l, r, t, d);
      out.push(m === t ? [rx, ry, 0, -1, m] : m === l ? [rx, ry, -1, 0, m] : m === r ? [rx, ry, 1, 0, m] : [rx, ry, 0, 1, m]);
    }
    // terrain corners inside us
    for (const [x, y] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h]]) {
      const rx = x - b.x, ry = y - b.y, lx = rx * b.c + ry * b.s, ly = -rx * b.s + ry * b.c;
      const px = hw - Math.abs(lx), py = hh - Math.abs(ly);
      if (px <= 0 || py <= 0) continue;
      if (py < px) { const g = ly > 0 ? -1 : 1; out.push([rx, ry, -b.s * g, b.c * g, py]); }
      else { const g = lx > 0 ? -1 : 1; out.push([rx, ry, b.c * g, b.s * g, px]); }
    }
  }
  return out;
}

/** One game tick. `rope` is { x, y, length, lx, ly } or null when falling free. */
function advance(prev, h, rope, solids) {
  const b = { ...prev, impact: 0 };
  const hw = h.w / 2, hh = h.h / 2, inertia = (h.w * h.w + h.h * h.h) / 12;
  for (let i = 0; i < SUB; i++) {
    b.vx *= DRAG;
    b.vy = b.vy * DRAG + GRAVITY * H;
    b.spin *= SPIN_DRAG;
    const { x, y, c, s } = b;
    b.x += b.vx * H;
    b.y += b.vy * H;
    turn(b, b.spin * H);
    const hits = touch(b, hw, hh, solids, []);
    for (const hit of hits) {
      const [rx, ry, nx, ny, depth] = hit;
      const speed = -((b.vx - b.spin * ry) * nx + (b.vy + b.spin * rx) * ny);
      hit.push(speed);
      if (speed > b.impact) { b.impact = speed; b.hitX = b.x + rx; b.hitY = b.y + ry; }
      nudge(b, inertia, rx, ry, nx, ny, depth / hits.length);
    }
    if (rope) {
      const rx = rope.lx * b.c - rope.ly * b.s, ry = rope.lx * b.s + rope.ly * b.c;
      const dx = b.x + rx - rope.x, dy = b.y + ry - rope.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d > rope.length) nudge(b, inertia, rx, ry, -dx / d, -dy / d, d - rope.length);   // a chain only pulls
    }
    b.vx = (b.x - x) / H;
    b.vy = (b.y - y) / H;
    b.spin = (c * b.s - s * b.c) / H;
    for (const [rx, ry, nx, ny, , speed] of hits) {
      // Being pushed out of the ground must not turn into a trampoline.
      const away = (b.vx - b.spin * ry) * nx + (b.vy + b.spin * rx) * ny - Math.max(0, speed) * BOUNCE;
      if (away > 0) {
        const lever = rx * ny - ry * nx, j = -away / (1 + lever * lever / inertia) / hits.length;
        b.vx += nx * j;
        b.vy += ny * j;
        b.spin += j * lever / inertia;
      }
      const slide = (b.vx - b.spin * ry) * -ny + (b.vy + b.spin * rx) * nx;
      const arm = rx * nx + ry * ny, k = -slide * FRICTION / (1 + arm * arm / inertia);
      b.vx += -ny * k;
      b.vy += nx * k;
      b.spin += k * arm / inertia;
    }
  }
  return b;
}

/** A motion worked out tick by tick on demand, until it settles. */
class Motion {
  constructor(start, h, rope, solids) {
    this.frames = [start];
    this.next = (f) => advance(f, h, rope, solids);
    this.still = 0;
    this.done = false;
  }
  at(n) {
    while (!this.done && this.frames.length <= n) {
      const f = this.next(this.frames[this.frames.length - 1]);
      this.still = Math.abs(f.vx) + Math.abs(f.vy) < 6 && Math.abs(f.spin) < 0.02 ? this.still + 1 : 0;
      this.done = this.still > 40 || f.y > WORLD.h + 500 || this.frames.length >= MAX_TICKS;
      if (this.done) Object.assign(f, { vx: 0, vy: 0, spin: 0, impact: 0 });
      this.frames.push(f);
    }
    return this.frames[Math.min(n, this.frames.length - 1)];
  }
}

const cache = new WeakMap();   // hanging platform -> its motions
function motion(h, key, make) {
  let all = cache.get(h);
  if (!all) cache.set(h, all = new Map());
  let m = all.get(key);
  if (!m) {
    if (all.size > 24) all.clear();
    all.set(key, m = make());
  }
  return m;
}

/** Pose at a whole tick. `breaks[c]` is the tick chain c snapped, or -1. */
function poseAt(h, tick, breaks, solids) {
  const rest = { x: h.x + h.w / 2, y: h.y + h.h / 2, c: 1, s: 0, vx: 0, vy: 0, spin: 0, impact: 0 };
  const n = h.chains.length;
  const order = h.chains.map((_, i) => i).filter((i) => breaks[i] >= 0).sort((a, b) => breaks[a] - breaks[b]);
  const loose = order.length === n ? breaks[order[n - 1]] : Infinity;             // last chain gone
  const single = n > 1 && order.length >= n - 1 ? breaks[order[n - 2]] : Infinity; // down to one chain
  if (tick <= Math.min(loose, single)) return rest;
  if (single >= loose) return motion(h, 'drop', () => new Motion(rest, h, null, solids)).at(tick - loose);

  const last = h.chains.findIndex((_, i) => !order.slice(0, n - 1).includes(i));
  const swing = motion(h, `${last}`, () => new Motion(rest, h,
    { x: h.x + h.chains[last], y: h.top, length: h.y - h.top, lx: h.chains[last] - h.w / 2, ly: -h.h / 2 }, solids));
  if (tick <= loose) return swing.at(tick - single);
  return motion(h, `${last}:${loose - single}`, () => new Motion(swing.at(loose - single), h, null, solids)).at(tick - loose);
}

/** The platform as a solid at any time, whole tick or in between. */
export function slabAt(h, tick, breaks, solids) {
  const t0 = Math.floor(tick), f = tick - t0;
  let p = poseAt(h, t0, breaks, solids);
  if (f > 0) {
    const q = poseAt(h, t0 + 1, breaks, solids), mix = (k) => p[k] + (q[k] - p[k]) * f;
    const c = mix('c'), s = mix('s'), n = Math.sqrt(c * c + s * s) || 1;
    p = { x: mix('x'), y: mix('y'), c: c / n, s: s / n, vx: mix('vx'), vy: mix('vy'), spin: mix('spin'), impact: 0 };
  }
  const hw = h.w / 2, hh = h.h / 2, rot = Math.abs(p.s) > 0.002;
  const bw = rot ? Math.abs(p.c) * hw + Math.abs(p.s) * hh : hw, bh = rot ? Math.abs(p.s) * hw + Math.abs(p.c) * hh : hh;
  return {
    x: p.x - bw, y: p.y - bh, w: bw * 2, h: bh * 2,      // bounding box; exact when level
    cx: p.x, cy: p.y, hw, hh, c: p.c, s: p.s, rot, dyn: true, body: true, gone: p.y - bh > WORLD.h + 100,
    vx: p.vx, vy: p.vy, spin: p.spin, impact: p.impact, hitX: p.hitX, hitY: p.hitY,
  };
}

/** Chain c as a line from its anchor to the platform. */
export function chainLine(h, c, slab) {
  const lx = h.chains[c] - h.w / 2, ly = -h.h / 2;
  return { ax: h.x + h.chains[c], ay: h.top, bx: slab.cx + lx * slab.c - ly * slab.s, by: slab.cy + lx * slab.s + ly * slab.c };
}
