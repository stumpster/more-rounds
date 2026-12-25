// Helpers shared by several cards.

export function nearestEnemy(game, player, from = player, range = Infinity) {
  let best = null;
  for (const o of game.players) {
    if (!o.alive || o === player) continue;
    const d = Math.hypot(o.x - from.x, o.y - from.y);
    if (d < range) { best = o; range = d; }
  }
  return best;
}

export const freshShots = (game, player) => game.bullets.filter((b) => b.owner === player.id && b.age === 0 && !b.tag);

/** True at most once every `seconds` per player and name. */
export function every(game, player, name, seconds) {
  const now = game.roundTick / 60;
  if (now < (player.mem[name] ?? 0)) return false;
  player.mem[name] = now + seconds;
  return true;
}

const has = (player, id) => player.cards.includes(id);

export function layMine(game, player, at, { damage = 30, radius = 95, generation = 0 } = {}) {
  const mine = game.zones.filter((z) => z.type === 'mine' && z.owner === player.id);
  if (mine.length >= 10) mine[0].dead = true;
  const infested = has(player, 'infestation');
  let armed = 0.5;
  return game.addZone({
    type: 'mine', owner: player.id, x: at.x, y: at.y, r: 10, t: infested ? 999 : 7, on: at.on,
    onTick({ zone, dt }) {
      armed -= dt;
      if (armed > 0) return;
      if (has(player, 'hunter-mines')) {
        const prey = nearestEnemy(game, player, zone, 380);
        const step = prey ? Math.sign(prey.x - zone.x) * 150 * dt : 0;
        if (step && game.solidAt(zone.x + step * 5, zone.y + 14, 8) && !game.solidAt(zone.x + step * 5, zone.y - 8, 5)) zone.x += step;
      }
      if (!game.players.some((o) => o.alive && o !== player && Math.hypot(o.x - zone.x, o.y - zone.y) < 42 + o.stats.size)) return;
      zone.dead = true;
      game.blast(zone.x, zone.y, radius, damage, player);
      if (infested && generation < 2) {
        for (const side of [-70, 70]) {
          if (game.solidAt(zone.x + side, zone.y + 14, 8)) layMine(game, player, { x: zone.x + side, y: zone.y, on: zone.on }, { damage, radius, generation: generation + 1 });
        }
      }
    },
  });
}
