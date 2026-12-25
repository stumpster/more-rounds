// Helpers shared by several cards.

export function nearestEnemy(game, player, from = player, range = Infinity) {
  let best = null;
  for (const o of game.players) {
    if (!o.alive || game.allied(player, o)) continue;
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
      if (!game.players.some((o) => o.alive && game.hostile(player, o) && Math.hypot(o.x - zone.x, o.y - zone.y) < 42 + o.stats.size)) return;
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

/** Push a player along for a while, like a rocket strapped to them. `splat` hurts them if they hit something. */
export function thrust(game, player, victim, { angle, seconds, speed = 760, splat = 0, rope = false, crash = false }) {
  if (!victim.alive) return;
  const t = seconds / (1 + victim.stats.poise);
  const lift = rope ? 0 : 0.25;   // a little upward, or the floor eats the push
  Object.assign(victim, { pushT: t, pushX: Math.cos(angle) * speed, pushY: (Math.sin(angle) - lift) * speed });
  for (const z of game.zones) if (z.victim === victim.id && z.type === 'thruster') z.dead = true;
  let before = 0;
  game.addZone({ type: 'thruster', owner: player?.id, victim: victim.id, angle, rope, x: victim.x, y: victim.y, t,
    onTick({ zone }) {
      zone.x = victim.x; zone.y = victim.y;
      if (!victim.alive || victim.pushT <= 0) { zone.dead = true; return; }
      const now = victim.vx * Math.cos(angle) + victim.vy * Math.sin(angle);
      if (splat && before > 380 && now < 120) {
        zone.dead = true;
        victim.pushT = 0;
        game.fxAdd({ k: 'slam', x: victim.x, y: victim.y, d: 800 });
        game.fxAdd({ k: 'hurt', x: victim.x, y: victim.y, i: victim.id, d: splat });
        game.damage(victim, splat, player);
        if (crash) game.blast(victim.x, victim.y, 190, 45, player, { knock: 1.5 });
      }
      before = now;
    } });
}

const MAX_PATCHES = 6;   // of each type, per player
/**
 * Coat the top of whatever `bullet` just landed on. onTouch(player, dt) runs for
 * everyone standing in it. A shot into an existing patch renews it.
 */
export function layPatch(game, player, bullet, { type, r, t, onTouch }) {
  const s = game.solids[bullet.wall];
  if (!s || s.gone) return null;
  let { x } = bullet, y = s.y, reach = r;
  if (s.rot) {
    const l = { x: (x - s.cx) * s.c + (bullet.y - s.cy) * s.s, y: -(x - s.cx) * s.s + (bullet.y - s.cy) * s.c };
    if (l.y > -s.hh + 3 || s.c < 0.5) return null;
    x = s.cx + l.x * s.c + s.hh * s.s; y = s.cy + l.x * s.s - s.hh * s.c;
  } else {
    if (bullet.y > s.y + 3) return null;   // hit the side or the underside
    reach = Math.min(r, s.w / 2);
    x = Math.min(s.x + s.w - reach, Math.max(s.x + reach, x));
  }
  const mine = game.zones.filter((z) => z.type === type && z.owner === player.id && !z.dead);
  const old = mine.find((z) => z.on === bullet.wall && Math.hypot(z.x - x, z.y - y) < reach * 0.8);
  if (old) { old.t = t; return old; }
  if (mine.length >= MAX_PATCHES) mine[0].dead = true;
  return game.addZone({ type, owner: player.id, x, y, r: reach, t, on: bullet.wall,
    onTick({ zone, dt }) {
      for (const p of game.players) {
        if (p.alive && p.on === zone.on && Math.hypot(p.x - zone.x, p.y + p.stats.size - zone.y) < zone.r + p.stats.size * 0.6) onTouch(p, dt);
      }
    } });
}

/** A bomb on a fuse, stuck to `victim` or to whatever the bullet landed on. */
export function stickBomb(game, player, bullet, victim, power = 1) {
  const damage = game.bulletDamage(bullet) * power, radius = game.blastRadius(bullet, 85) * (power > 1 ? 1.25 : 1);
  return plantBomb(game, player, { x: bullet.x, y: bullet.y, on: bullet.wall }, victim, { damage, radius, copies: has(player, 'chain-letter') ? 3 : 0 });
}

/** `copies`: how many more times it is passed on to nearby enemies. */
function plantBomb(game, player, at, victim, { damage, radius, copies }) {
  const mine = game.zones.filter((z) => z.type === 'sticky' && z.owner === player.id && !z.dead);
  if (mine.length >= 12) mine[0].dead = true;
  const dx = victim ? (at.x - victim.x) * 0.8 : 0, dy = victim ? (at.y - victim.y) * 0.8 : 0;
  return game.addZone({ type: 'sticky', owner: player.id, x: at.x, y: at.y, r: 8, t: 0.9, on: victim ? -1 : at.on,
    onTick({ zone }) { if (victim?.alive) { zone.x = victim.x + dx; zone.y = victim.y + dy; } },
    onEnd({ zone }) {
      game.blast(zone.x, zone.y, radius, damage, player);
      if (!copies) return;
      const near = game.players.filter((o) => o.alive && game.hostile(player, o)).map((o) => ({ o, d: Math.hypot(o.x - zone.x, o.y - zone.y) }));
      for (const { o } of near.filter((q) => q.d < 420).sort((a, b) => a.d - b.d).slice(0, 2)) {
        plantBomb(game, player, { x: o.x, y: o.y - o.stats.size }, o, { damage: damage * 0.7, radius, copies: copies - 1 });
      }
    } });
}
