// Moving parts of a map. Every position is a pure function of round time (in
// ticks) plus the ticks at which chains snapped, so the server and all
// browsers agree without streaming positions.

import { TICK, WORLD, toLocal, toWorld } from './physics.js';
import { slabAt } from './slab.js';

const TAU = Math.PI * 2;

/** Travel from 0 (home) to 1 (`to`) at time t seconds. */
function travel(o, t) {
  const T = o.seconds;
  if (o.mode === 'piston') {
    // Rest, twitch as a warning, slam out, hold, slide back.
    const u = (((t + o.phase * T) % T) + T) % T, rest = T - 1.1;
    if (u < rest - 0.45) return 0;
    if (u < rest) return 0.07;
    if (u < rest + 0.1) return 0.07 + 0.93 * (u - rest) / 0.1;
    if (u < rest + 0.5) return 1;
    return 1 - (u - rest - 0.5) / 0.6;
  }
  return 0.5 - 0.5 * Math.cos(TAU * (t / T + o.phase));
}

const along = (o, tick) => {
  if (!o.to) return { x: o.x, y: o.y };
  const f = travel(o, tick * TICK);
  return { x: o.x + (o.to[0] - o.x) * f, y: o.y + (o.to[1] - o.y) * f };
};

/**
 * Every solid at `tick`: fixed ones, then movers, then hanging platforms.
 * Indexes are stable all round, so a player can remember what they stand on.
 * `broke[i][c]` is the tick chain c of hanging platform i snapped, or -1.
 */
export function solidsAt(map, tick, broke = []) {
  if (!map.movers.length && !map.hanging.length) return map.solids;
  const out = map.solids.slice();
  const add = (o, now, before) => out.push({
    x: now.x, y: now.y, w: o.w, h: o.h, dyn: true, gone: now.y > WORLD.h + 100,
    vx: (now.x - before.x) / TICK, vy: (now.y - before.y) / TICK,
  });
  for (const m of map.movers) add(m, along(m, tick), along(m, tick - 1));
  if (map.hanging.length && !broke.length) broke = map.hanging.map((h) => h.chains.map(() => -1));
  map.hanging.forEach((_, i) => out.push(slabAt(map, i, tick, broke)));
  return out;
}

const RISE = 20, HIGHEST = 120;   // px per second, and the y where it stops
/** Surface of the pit. It starts to climb once the round has lasted `after` seconds. */
export const pitAt = (tick, after) => Math.min(WORLD.h, Math.max(HIGHEST, WORLD.h - (tick * TICK - after) * RISE));
export const pitIsFull = (y) => y <= HIGHEST;

/** Where a point stuck to `from` ends up when that platform has moved to `to`. */
export function carry(point, from, to) {
  if (!from.body) return { x: point.x + to.x - from.x, y: point.y + to.y - from.y };
  return toWorld(to, toLocal(from, point.x, point.y));
}

export function hazardAt(h, tick) {
  if (h.type === 'ball') {
    const a = h.swing * Math.cos(TAU * (tick * TICK / h.seconds + h.phase));
    return { x: h.x + Math.sin(a) * h.length, y: h.y + Math.cos(a) * h.length };
  }
  return along(h, tick);
}

const HAZARDS = {
  saw: { r: 28, damage: 30, knock: 620 },
  ball: { r: 40, damage: 20, knock: 950, length: 400, swing: 0.9 },
  bumper: { r: 34, damage: 0, knock: 950 },
  spikes: { h: 18, damage: 25, knock: 760 },
  fan: { blow: [0, -550] },
};

/** Fill in defaults and check a map definition. Used by api.map(). */
export function normalizeMap(m) {
  if (!m.id || !(m.solids?.length || m.hanging?.length) || !(m.spawns?.length >= 2)) {
    throw new Error('a map needs an id, solids or hanging platforms, and 2+ spawns');
  }
  const check = (o, keys, what) => {
    for (const k of keys) if (!Number.isFinite(o[k])) throw new Error(`map "${m.id}": ${what} needs a number for "${k}"`);
    if (o.to && !(o.to.length === 2 && o.to.every(Number.isFinite))) throw new Error(`map "${m.id}": ${what} "to" must be [x, y]`);
    return o;
  };
  const solids = (m.solids ?? []).map((s) => {
    const [x, y, w] = s;
    // Ground that reaches the bottom of the screen keeps going, so nobody can slip under it.
    const h = y + s[3] >= WORLD.h ? s[3] + 400 : s[3];
    return check({ x, y, w, h }, ['x', 'y', 'w', 'h'], 'solid');
  });
  const movers = (m.movers ?? []).map((o) => {
    const v = check({ seconds: 4, phase: 0, mode: 'glide', ...o }, ['x', 'y', 'w', 'h', 'seconds', 'phase'], 'mover');
    if (!v.to) throw new Error(`map "${m.id}": mover needs "to"`);
    if (!(v.seconds >= (v.mode === 'piston' ? 1.6 : 0.5))) throw new Error(`map "${m.id}": mover "seconds" is too short`);
    return v;
  });
  const hanging = (m.hanging ?? []).map((o, i, all) => {
    const v = check({ chains: [14, o.w - 14], chainHp: 100, top: 0, ...o }, ['x', 'y', 'w', 'h', 'chainHp', 'top'], 'hanging platform');
    if (v.on !== undefined) {
      const up = Number.isInteger(v.on) && v.on >= 0 && v.on < i ? all[v.on] : null;
      if (!up) throw new Error(`map "${m.id}": "on" must be the index of an earlier hanging platform`);
      if (v.chains.some((c) => v.x + c < up.x || v.x + c > up.x + up.w)) throw new Error(`map "${m.id}": chains must reach the platform above`);
      v.top = up.y + up.h;
    }
    if (!v.chains.length || v.top >= v.y) throw new Error(`map "${m.id}": hanging platform needs chains above it`);
    return v;
  });
  const hazards = (m.hazards ?? []).map((o) => {
    if (!HAZARDS[o.type]) throw new Error(`map "${m.id}": unknown hazard "${o.type}"`);
    const v = { seconds: 4, phase: 0, ...HAZARDS[o.type], ...o };
    return check(v, ['x', 'y', ...(v.r ? ['r'] : ['w', 'h'])], o.type);
  });
  return { id: m.id, name: m.name ?? m.id, hue: m.hue ?? 200, spawns: m.spawns, solids, movers, hanging, hazards };
}
