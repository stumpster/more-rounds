// Plays recorded snapshots back in slow motion: the kill cam after each round,
// and the Play of the Game at the end of a match.

import { WORLD, TICK } from '../shared/physics.js';
import { solidsAt, pitAt } from '../shared/world.js';
import { KILL_CAM, playAt, potgCuts } from '../shared/cuts.js';

const lerp = (a, b, f) => a + (b - a) * f;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const EDGE = 55;   // px the camera may look past the level, so nobody at the rim is cropped

/**
 * A recording. The returned function gives the scene at a moment (in server
 * seconds) and passes every effect to `onEffect` as it goes by.
 */
function player(snaps, { map, players: cast, pitAfter }) {
  let next = -1;
  return (now, onEffect) => {
    let i = snaps.length - 1;
    while (i > 0 && snaps[i].t > now) i--;
    const a = snaps[i], b = snaps[i + 1] ?? a, f = b === a ? 0 : clamp((now - a.t) / (b.t - a.t), 0, 1);
    if (next < 0) next = i + 1;
    for (; next <= i; next++) for (const e of snaps[next].fx) if (e.k !== 'emote') onEffect(e);

    const time = lerp(a.rt, b.rt, f), players = [];
    for (const p of a.p) {
      const info = cast.find((o) => o.id === p.i), q = b.p.find((o) => o.i === p.i) ?? p;
      if (!info) continue;
      const far = Math.hypot(q.x - p.x, q.y - p.y) > 160;   // teleported
      players.push({ ...p, info, x: far ? p.x : lerp(p.x, q.x, f), y: far ? p.y : lerp(p.y, q.y, f) });
    }
    const bullets = a.b.map(([id, x, y, vx, vy, r, color]) => {
      const q = b.b.find((o) => o[0] === id), s = now - a.t;
      return { id, vx, vy, r, color, x: q ? lerp(x, q[1], f) : x + vx * s, y: q ? lerp(y, q[2], f) : y + vy * s };
    });
    const barrels = a.bl.map(([id, x, y, lit]) => {
      const q = b.bl.find((o) => o[0] === id);
      return { x: q ? lerp(x, q[1], f) : x, y: q ? lerp(y, q[2], f) : y, lit };
    });
    const balls = a.wr.map((q, n) => (q.length === 3 && b.wr[n].length === 3 ? [0, lerp(q[1], b.wr[n][1], f), lerp(q[2], b.wr[n][2], f)] : q));
    return { map, time, players, bullets, barrels, balls, zones: a.z, chains: a.ch, walls: a.wl, pressed: a.bt, turns: a.tu,
      solids: solidsAt(map, time, a.br, a.wb, a.bt), pitY: pitAt(time, pitAfter) };
  };
}

/** Camera on (x, y). `u` from 0 to 1 is how far it has moved in. */
function camera(x, y, zoom, u = 1) {
  const hw = WORLD.w / 2 / zoom - EDGE * u, hh = WORLD.h / 2 / zoom - EDGE * u;
  return { zoom, x: clamp(x, hw, WORLD.w - hw), y: clamp(y, hh, WORLD.h - hh) };
}
const near = (a, b) => a && b && Math.hypot(a.x - b.x, a.y - b.y) < 700;

// ---------- kill cam ----------

export const warp = (t) => playAt(KILL_CAM, t);

let tape = [], key = '', reel = null;
export function record(snap) {
  if (snap.ph !== 'fight' && snap.ph !== 'roundEnd') return;
  tape.push(snap);
  if (tape.length > 135) tape.shift();   // 4.5 seconds
}
export function wipe() { tape = []; key = ''; }

/** The scene `t` seconds into the replay of `kill`, or null if this browser did not see it happen. */
export function replayScene(kill, state, t, onStart, onEffect) {
  const { at, speed } = warp(Math.max(0, t));
  if (tape.length < 2 || tape[0].t > kill.k * TICK - 0.1 || tape.at(-1).t < kill.k * TICK) return null;
  if (key !== `${state.round}/${kill.k}`) { key = `${state.round}/${kill.k}`; reel = player(tape, state); onStart(); }
  const scene = reel(kill.k * TICK + at, onEffect);
  // Move in on the victim, leaning toward whoever did it.
  const victim = scene.players.find((p) => p.i === kill.victim) ?? kill, killer = scene.players.find((p) => p.i === kill.killer && p.i !== kill.victim);
  const lean = near(killer, victim) ? 0.3 : 0, u = clamp((at - KILL_CAM.from) / 0.5, 0, 1), s = u * u * (3 - 2 * u);
  scene.cam = camera(lean ? lerp(victim.x, killer.x, lean) : victim.x, lean ? lerp(victim.y, killer.y, lean) : victim.y, 1 + 0.7 * s, u);
  return { speed, scene };
}

// ---------- play of the game ----------

/** Returns a function: seconds into the clip -> { scene, speed, count: kills so far, since: seconds watched since the last one }. */
export function playOfTheGame(best, clip) {
  if (!clip || clip.id !== best.id || clip.snaps.length < 2) return null;
  const read = player(clip.snaps.map((s) => ({ ...s, t: s.k * TICK })), clip.look), cuts = potgCuts(best.kills), end = best.kills.at(-1).k * TICK;
  let cam = null, count = 0, since = 0;
  return (t, onEffect) => {
    const { at, speed } = playAt(cuts, Math.max(0, t)), now = end + at, scene = read(now, onEffect);
    const done = best.kills.filter((q) => q.k * TICK <= now).length;
    if (done !== count) { count = done; since = t; }
    // Follow the star, with whoever is next in line kept in view. Stay on a victim for a moment after the kill.
    const target = best.kills.find((q) => q.k * TICK > now - 0.12) ?? best.kills.at(-1);
    const hero = scene.players.find((p) => p.i === best.star), prey = scene.players.find((p) => p.i === target.victim && p.i !== best.star) ?? hero;
    const a = hero ?? prey ?? { x: WORLD.w / 2, y: WORLD.h / 2 }, b = prey ?? a, apart = Math.hypot(a.x - b.x, a.y - b.y);
    const want = { x: lerp(a.x, b.x, 0.55), y: lerp(a.y, b.y, 0.55), zoom: clamp(1000 / (apart + 330), 1, speed < 0.5 ? 2 : 1.7) };
    const k = cam ? 0.07 : 1;
    cam = cam ? { x: lerp(cam.x, want.x, k), y: lerp(cam.y, want.y, k), zoom: lerp(cam.zoom, want.zoom, k) } : want;
    scene.cam = camera(cam.x, cam.y, cam.zoom);
    return { scene, speed, count, since: t - since };
  };
}
