// More upgrades, mostly here to feed combos.

import { freshShots, layMine } from './parts.js';

export default function (api) {
  api.card({ id: 'ghost-rounds', name: 'Ghost Rounds', desc: 'Shots ignore walls for the first moment of flight.', rarity: 'uncommon',
    stats: ['+Pass through terrain for 0.4s', '-10% damage'],
    apply(s) { s.ghost += 0.4; s.damage *= 0.9; } });
  api.card({ id: 'overcharge', name: 'Overcharge', desc: 'Hold your fire for a second and the next shot hits far harder.', rarity: 'uncommon',
    stats: ['+130% damage after 1s without shooting'],
    apply() {},
    hooks: {
      onTick({ player }) { if (player.sinceShot > 1) player.mem.charged = true; },
      onShoot({ game, player }) {
        if (!player.mem.charged) return;
        player.mem.charged = false;
        for (const b of freshShots(game, player)) { b.damage *= 2.3; b.r = Math.min(40, b.r * 1.5); b.charged = true; }
      },
    } });
  api.card({ id: 'adrenaline', name: 'Adrenaline', desc: 'You are at your best when it is going badly.',
    stats: ['+Below half health: double reload speed', '+Below half health: 50% faster fire rate'],
    apply() {},
    hooks: { onTick({ player, dt }) {
      if (player.hp > player.stats.maxHp / 2) return;
      player.sinceShot += dt;
      player.fireCd = Math.max(0, player.fireCd - dt * 0.5);
    } } });
  api.card({ id: 'mine-layer', name: 'Mine Layer', desc: 'A miss is just a trap you have not sprung yet.', rarity: 'uncommon',
    stats: ['+Shots that land leave a mine for 7s'],
    apply() {},
    hooks: { onLand({ game, player, bullet }) {
      if (player && !bullet.tag) layMine(game, player, { x: bullet.x, y: bullet.y, on: bullet.wall });
    } } });
}
