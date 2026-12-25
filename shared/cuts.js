// Slow-motion timing, shared so the server knows how long a replay runs.
// Times are in seconds relative to the last kill in the clip.

export function makeCuts(kills, { before, after, fast, slow }) {
  const list = [], add = (end, speed) => { if (end > (list.at(-1)?.[0] ?? kills[0] - before)) list.push([end, speed]); };
  for (const k of kills) { add(k - 0.25, fast); add(k + 0.1, slow); }
  add(kills.at(-1) + after, fast);
  return { from: kills[0] - before, list };
}

/** `t` seconds of watching: { at: moment in the clip, speed }. Speed is 0 past the end. */
export function playAt({ from, list }, t) {
  let at = from;
  for (const [end, speed] of list) {
    const need = (end - at) / speed;
    if (t < need) return { at: at + t * speed, speed };
    t -= need;
    at = end;
  }
  return { at, speed: 0 };
}

export function runTime({ from, list }) {
  let at = from, sum = 0;
  for (const [end, speed] of list) { sum += (end - at) / speed; at = end; }
  return sum;
}

export const KILL_CAM = makeCuts([0], { before: 0.8, after: 0.4, fast: 0.6, slow: 0.22 });

// ---- play of the game ----
export const POTG_TITLE = 3;            // seconds of title animation before the clip
export const POTG = { before: 1.2, after: 0.5, fast: 0.8, slow: 0.2 };
/** `kills`: [{ k: tick }], oldest first. */
export const potgCuts = (kills) => makeCuts(kills.map((q) => (q.k - kills.at(-1).k) / 60), POTG);
