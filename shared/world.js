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

const WARNING = 0.45;   // seconds between a button press and its platform moving
/** Seconds from the press until a triggered platform is home again. */
export const cycleOf = (o) => WARNING + o.seconds + o.hold + 1;
/** Travel of a platform that waits for one of its buttons. `pressed` holds each button's last press tick, or -1. */
function triggered(o, tick, pressed) {
  const at = Math.max(-1, ...o.buttons.map((b) => pressed[b] ?? -1));
  const u = (tick - at) * TICK - WARNING;
  if (at < 0 || u <= 0) return 0;
  if (u < o.seconds) return u / o.seconds;
  return Math.max(0, Math.min(1, 1 - (u - o.seconds - o.hold)));
}

const along = (o, tick, pressed = []) => {
  if (!o.to) return { x: o.x, y: o.y };
  const f = o.mode === 'triggered' ? triggered(o, tick, pressed) : travel(o, tick * TICK);
  return { x: o.x + (o.to[0] - o.x) * f, y: o.y + (o.to[1] - o.y) * f };
};

/**
 * Every solid at `tick`: fixed ones, then movers, hanging platforms and breakable walls.
 * Indexes are stable all round, so a player can remember what they stand on.
 * `broke[i][c]` is the tick chain c of hanging platform i snapped, or -1.
 * `smashed` and `pressed` are the same for walls and buttons.
 */
export function solidsAt(map, tick, broke = [], smashed = [], pressed = []) {
  if (!map.movers.length && !map.hanging.length && !map.walls.length) return map.solids;
  const out = map.solids.slice();
  const add = (o, now, before) => out.push({
    x: now.x, y: now.y, w: o.w, h: o.h, dyn: true, gone: now.y > WORLD.h + 100,
    vx: (now.x - before.x) / TICK, vy: (now.y - before.y) / TICK,
  });
  for (const m of map.movers) add(m, along(m, tick, pressed), along(m, tick - 1, pressed));
  if (map.hanging.length && !broke.length) broke = map.hanging.map((h) => h.chains.map(() => -1));
  map.hanging.forEach((_, i) => out.push(slabAt(map, i, tick, broke)));
  map.walls.forEach((w, i) => out.push(smashed[i] >= 0 && tick > smashed[i] ? RUBBLE : w));
  return out;
}

const CALM = 0.3, TURN = 0.6;   // seconds after a button press until the wind starts to change, and how long it takes
/**
 * How hard fan `f` blows at `tick`: 1 is full, 0 still, -1 reversed.
 * `turn` is null or { at, from, to }: a button was pressed at tick `at`. With
 * `f.lasts` the wind goes back to normal that many seconds later.
 */
export function windAt(f, tick, turn) {
  let k = 1;
  if (turn) {
    const u = (tick - turn.at) * TICK - CALM, ramp = (v) => Math.min(1, Math.max(0, v / TURN));
    k = turn.from + (turn.to - turn.from) * ramp(u);
    if (f.lasts) k += (1 - turn.to) * ramp(u - f.lasts);
  }
  if (f.pulse) k *= Math.min(1, Math.max(0, 0.5 + 1.8 * Math.sin(TAU * (tick * TICK / f.pulse + f.phase))));
  return k;
}
/** The map's fans with the wind they have at `tick`. `turns` has one entry per hazard. */
export const fansAt = (map, tick, turns = []) => map.hazards.flatMap((f, i) => {
  if (f.type !== 'fan') return [];
  const k = windAt(f, tick, turns[i]);
  return [{ x: f.x, y: f.y, w: f.w, h: f.h, blow: [f.blow[0] * k, f.blow[1] * k] }];
});

const RUBBLE = { x: 0, y: 1e5, w: 1, h: 1, gone: true };   // keeps a broken wall's index
const RISE = 20, HIGHEST = 120;   // px per second, and the y where it stops
/** Surface of the pit. It starts to climb once the round has lasted `after` seconds. */
export const pitAt = (tick, after) => Math.min(WORLD.h, Math.max(HIGHEST, WORLD.h - (tick * TICK - after) * RISE));
export const pitIsFull = (y) => y <= HIGHEST;

/** Where a point stuck to `from` ends up when that platform has moved to `to`. */
export function carry(point, from, to) {
  if (!from.body) return { x: point.x + to.x - from.x, y: point.y + to.y - from.y };
  return toWorld(to, toLocal(from, point.x, point.y));
}

/** Where a hazard is on its fixed path. A ball leaves that path when its chain breaks; the server moves it from then on. */
export function hazardAt(h, tick) {
  if (h.type === 'ball') {
    const a = h.swing * Math.cos(TAU * (tick * TICK / h.seconds + h.phase));
    return { x: h.x + Math.sin(a) * h.length, y: h.y + Math.cos(a) * h.length };
  }
  return along(h, tick);
}

const HAZARDS = {
  saw: { r: 28, damage: 30, knock: 620 },
  ball: { r: 40, damage: 20, knock: 950, length: 400, swing: 0.9, chainHp: 100, looseDamage: 35 },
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
    const wait = o.mode === 'triggered';
    const v = check({ seconds: wait ? 0.35 : 4, phase: 0, mode: 'glide', ...(wait && { hold: 1.5, buttons: [] }), ...o }, ['x', 'y', 'w', 'h', 'seconds', 'phase'], 'mover');
    if (!v.to) throw new Error(`map "${m.id}": mover needs "to"`);
    if (!(v.seconds >= (v.mode === 'piston' ? 1.6 : wait ? 0.15 : 0.5))) throw new Error(`map "${m.id}": mover "seconds" is too short`);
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
  const walls = (m.walls ?? []).map((o) => check({ hp: 120, ...o }, ['x', 'y', 'w', 'h', 'hp'], 'wall'));
  const barrels = (m.barrels ?? []).map((o) => check({ ...o }, ['x', 'y'], 'barrel'));
  const buttons = (m.buttons ?? []).map((o, i) => {
    const v = check({ w: 56, h: 12, cooldown: 7, ...o }, ['x', 'y', 'w', 'h', 'cooldown'], 'button');
    const bad = (why) => { throw new Error(`map "${m.id}": button ${i} ${why}`); };
    if (v.does === 'move') {
      const o2 = movers[v.target];
      if (o2?.mode !== 'triggered') bad('needs "target": the index of a mover with mode "triggered"');
      o2.buttons = [...o2.buttons, i];
      v.cooldown = Math.max(v.cooldown, cycleOf(o2));
    } else if (v.does === 'drop') {
      if (!hanging[v.target]) bad('needs "target": the index of a hanging platform');
      v.cooldown = 9999;   // it can only fall once
    } else if (v.does === 'wind') {
      v.target = [v.target].flat();
      if (!v.target.length || v.target.some((t) => hazards[t]?.type !== 'fan')) bad('needs "target": the index of a hazard of type "fan", or a list of them');
      if (o.cooldown === undefined) v.cooldown = 2 + Math.max(...v.target.map((t) => hazards[t].lasts ?? 0));
    } else if (v.does === 'release') {
      if (hazards[v.target]?.type !== 'ball') bad('needs "target": the index of a hazard of type "ball"');
      v.cooldown = 9999;
    } else if (v.does === 'barrels') {
      if (!v.at?.length || !v.at.every(Number.isFinite)) bad('needs "at": a list of x positions');
    } else if (v.does === 'cannon') {
      if (![v.from, v.to].every((q) => q?.length === 2 && q.every(Number.isFinite))) bad('needs "from" and "to": [x, y]');
      v.shots ??= 6;
    } else bad(`cannot do "${v.does}"`);
    return v;
  });
  return { id: m.id, name: m.name ?? m.id, hue: m.hue ?? 200, spawns: m.spawns, solids, movers, hanging, hazards, walls, barrels, buttons };
}
