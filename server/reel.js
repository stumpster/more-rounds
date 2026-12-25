// Keeps the recording of the best moment of a match, for the Play of the Game.

import { POTG } from '../shared/cuts.js';

const KEEP = 60 * 6.5;   // ticks of recent play to hold on to

export class Reel {
  constructor() { this.recent = []; this.saved = null; this.clip = null; }

  /** `json` is a finished snapshot. */
  add(game, json) {
    if (game.phase !== 'fight' && game.phase !== 'roundEnd') { this.recent = []; return; }
    this.recent.push([game.tickNo, json]);
    while (this.recent[0][0] < game.tickNo - KEEP) this.recent.shift();
    const { best } = game;
    if (!best || best === this.saved || game.tickNo < best.kills.at(-1).k + POTG.after * 60 + 4) return;
    const from = best.kills[0].k - POTG.before * 60 - 4, to = best.kills.at(-1).k + POTG.after * 60 + 4;
    this.saved = best;
    // How everyone looked then: they may have new upgrades, or be gone, by the end.
    const look = { map: game.map, pitAfter: game.rules.suddenDeathAfter, players: game.players.map(({ id, name, color, team, face, stats: { size, maxHp, bulletSize, shieldRadius } }) => ({ id, name, color, team, face, stats: { size, maxHp, bulletSize, shieldRadius } })) };
    this.clip = `{"t":"clip","id":${best.id},"look":${JSON.stringify(look)},"snaps":[${this.recent.filter(([k]) => k >= from && k <= to).map(([, s]) => s)}]}`;
  }
}
