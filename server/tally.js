// Counts what each player did over a match, and turns it into the end screen.

import { ROASTS } from '../content/roasts.js';

export const newTally = () => ({
  rounds: 0, wins: 0, deaths: 0,
  fired: 0, hits: 0,              // aimed shots only, not what cards spray out
  dealt: 0, selfDamage: 0,
  teamHits: 0, teamDamage: 0,     // shots that hit teammates, and all damage done to them
  selfHits: 0,                    // struck by their own bullet
  returned: 0,                    // struck by their own bullet after someone reflected it
  suicides: 0, pits: 0, roof: 0, hazards: 0, crushed: 0,
  shields: 0, useful: 0,          // raised by hand; and how many of those stopped anything
  firstOut: 0, quickest: Infinity, // seconds survived in their shortest round
  alive: 0, idle: 0,              // ticks
});

/** One entry per player, winners (an id, or a list of them) first: a roast and the numbers behind it. */
export function buildReport(players, winners, rounds, random) {
  const won = new Set([winners].flat());
  const cast = players.filter((p) => p.tally.rounds > 0);
  const total = cast.reduce((n, p) => n + p.tally.dealt, 0);
  const options = cast.flatMap((p) => {
    const t = { ...p.tally, wins: p.wins };
    const m = { rounds: t.rounds, players: cast.length, won: won.has(p.id), averageDealt: cast.length > 1 ? (total - t.dealt) / (cast.length - 1) : 0 };
    return ROASTS.map((roast) => {
      const score = roast.score(t, m);
      return { p, t, m, roast, score: score > 0 ? score * (0.9 + random() * 0.2) : 0 };
    }).filter((o) => o.score > 0);
  }).sort((a, b) => b.score - a.score);

  // Best fit first; each roast and each player is used once.
  const given = new Map(), used = new Set();
  for (const o of options) {
    if (given.has(o.p.id) || used.has(o.roast)) continue;
    given.set(o.p.id, o);
    used.add(o.roast);
  }
  return cast.map((p) => {
    const o = given.get(p.id), t = p.tally;
    return {
      id: p.id, wins: p.wins, title: o?.roast.title ?? '', line: o ? o.roast.lines[Math.floor(random() * o.roast.lines.length)](o.t, o.m) : '',
      stats: {
        accuracy: t.fired ? Math.min(100, Math.round(100 * t.hits / t.fired)) : null,
        dealt: Math.round(t.dealt), selfDamage: Math.round(t.selfDamage), pits: t.pits, wasted: t.shields - t.useful,
        quickest: Number.isFinite(t.quickest) ? Math.round(t.quickest * 10) / 10 : null,
      },
    };
  }).sort((a, b) => won.has(b.id) - won.has(a.id) || b.wins - a.wins);
}
