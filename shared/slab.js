// Rigid-body motion for a platform on chains. Shots only decide WHEN chains
// break, so motion after a break is always the same and can be worked out once
// and replayed. It uses only + - * / and sqrt, which every JS engine rounds
// identically, so server and browsers get the same swing to the last bit.
//
// A platform can hang from another (`on`). It follows its parent around, but its
// weight does not pull back on the parent.

import { TICK, WORLD, toWorld } from './physics.js';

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

/** One game tick. Each rope is { from, to, length, lx, ly }: its anchor moves from -> to. */
function advance(prev, h, ropes, solids) {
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
    const f = (i + 1) / SUB;
    for (let k = ropes.length > 1 ? ropes.length * 2 : ropes.length; k > 0; k--) {
      const rope = ropes[k % ropes.length];
      const ax = rope.from.x + (rope.to.x - rope.from.x) * f, ay = rope.from.y + (rope.to.y - rope.from.y) * f;
      const rx = rope.lx * b.c - rope.ly * b.s, ry = rope.lx * b.s + rope.ly * b.c;
      const dx = b.x + rx - ax, dy = b.y + ry - ay, d = Math.sqrt(dx * dx + dy * dy);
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

const restPose = (h) => ({ x: h.x + h.w / 2, y: h.y + h.h / 2, c: 1, s: 0, vx: 0, vy: 0, spin: 0, impact: 0 });

/** The tick platform i starts moving: down to its last chain, or its parent moves. */
function startOf(map, i, broke) {
  const h = map.hanging[i], n = h.chains.length;
  const cut = broke[i].filter((t) => t >= 0).sort((a, b) => a - b);
  const own = n > 1 && cut.length >= n - 1 ? cut[n - 2] : cut.length === n ? cut[n - 1] : Infinity;
  return h.on === undefined ? own : Math.min(own, startOf(map, h.on, broke));
}

/** Every break that affects platform i: its own chains, then those further up. */
const history = (map, i, broke) => {
  const out = [];
  for (let k = i; k !== undefined; k = map.hanging[k].on) out.push(...broke[k]);
  return out;
};

/** Where chain c of platform i is attached at a whole tick. */
function anchorAt(map, i, c, tick, broke) {
  const h = map.hanging[i], x = h.x + h.chains[c];
  if (h.on === undefined) return { x, y: h.top };
  const up = map.hanging[h.on], p = poseAt(map, h.on, tick, broke), lx = x - (up.x + up.w / 2), ly = up.h / 2;
  return { x: p.x + lx * p.c - ly * p.s, y: p.y + lx * p.s + ly * p.c };
}

/** One platform's motion for one set of breaks, worked out tick by tick on demand. */
class Motion {
  constructor(map, i, broke, start, past) {
    Object.assign(this, { map, i, start, past, broke: broke.map((b) => b.slice()) });
    this.frames = [restPose(map.hanging[i])];
    this.lastBreak = Math.max(...past);
    this.still = 0;
    this.done = false;
  }

  /** Reuse another motion's frames up to the tick where the two histories part. */
  inherit(other) {
    const until = this.sharedUntil(other) - this.start;
    this.frames = other.frames.slice(0, until + 1);
    if (other.done) while (this.frames.length <= until) this.frames.push(this.frames[this.frames.length - 1]);
  }
  sharedUntil(other) {
    if (other.start !== this.start) return -1;
    let t = Infinity;
    this.past.forEach((a, k) => {
      const b = other.past[k];
      if (a !== b) t = Math.min(t, a < 0 ? b : b < 0 ? a : Math.min(a, b));
    });
    return t;
  }

  at(tick) {
    const { map, i, broke, frames, start } = this, h = map.hanging[i];
    while (!this.done && frames.length <= tick - start) {
      const now = start + frames.length - 1;
      const ropes = [];
      h.chains.forEach((off, c) => {
        if (broke[i][c] >= 0 && broke[i][c] <= now) return;
        ropes.push({ from: anchorAt(map, i, c, now, broke), to: anchorAt(map, i, c, now + 1, broke),
          length: h.y - h.top, lx: off - h.w / 2, ly: -h.h / 2 });
      });
      const f = advance(frames[frames.length - 1], h, ropes, map.solids);
      this.still = Math.abs(f.vx) + Math.abs(f.vy) < 6 && Math.abs(f.spin) < 0.02 ? this.still + 1 : 0;
      // Settle only when nothing above is still moving and no known break lies ahead.
      this.done = now > this.lastBreak && (f.y > WORLD.h + 500 ||
        ((this.still > 40 || now - this.lastBreak > MAX_TICKS) && (h.on === undefined || motionOf(map, h.on, broke)?.endedBy(now) !== false)));
      if (this.done) Object.assign(f, { vx: 0, vy: 0, spin: 0, impact: 0 });
      frames.push(f);
    }
    return frames[Math.min(tick - start, frames.length - 1)];
  }
  endedBy(tick) { return this.done && this.start + this.frames.length - 1 <= tick; }
}

const cache = new WeakMap();   // hanging platform -> its recent motions
function motionOf(map, i, broke) {
  const start = startOf(map, i, broke);
  if (start === Infinity) return null;
  const h = map.hanging[i], past = history(map, i, broke), key = past.join();
  let all = cache.get(h);
  if (!all) cache.set(h, all = new Map());
  let m = all.get(key);
  if (!m) {
    m = new Motion(map, i, broke, start, past);
    let best = null, shared = start;
    for (const o of all.values()) {
      const t = m.sharedUntil(o);
      if (t > shared && t < Infinity) { best = o; shared = t; }
    }
    if (best) {
      best.at(shared);
      m.inherit(best);
    }
    if (all.size >= 16) all.delete(all.keys().next().value);
    all.set(key, m);
  }
  return m;
}

/** Pose at a whole tick. `broke[i][c]` is the tick chain c of platform i snapped, or -1. */
function poseAt(map, i, tick, broke) {
  const m = motionOf(map, i, broke);
  return m && tick > m.start ? m.at(tick) : restPose(map.hanging[i]);
}

/** The platform as a solid at any time, whole tick or in between. */
export function slabAt(map, i, tick, broke) {
  const h = map.hanging[i];
  const t0 = Math.floor(tick), f = tick - t0;
  let p = poseAt(map, i, t0, broke);
  if (f > 0) {
    const q = poseAt(map, i, t0 + 1, broke), mix = (k) => p[k] + (q[k] - p[k]) * f;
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

/** Chain c of hanging platform i as a line from its anchor, using this tick's `solids`. */
export function chainLine(map, i, c, solids) {
  const first = map.solids.length + map.movers.length, h = map.hanging[i];
  const end = toWorld(solids[first + i], { x: h.chains[c] - h.w / 2, y: -h.h / 2 });
  if (h.on === undefined) return { ax: h.x + h.chains[c], ay: h.top, bx: end.x, by: end.y };
  const up = map.hanging[h.on], a = toWorld(solids[first + h.on], { x: h.x + h.chains[c] - (up.x + up.w / 2), y: up.h / 2 });
  return { ax: a.x, ay: a.y, bx: end.x, by: end.y };
}
