// Combo upgrades: only offered once a player owns every card in `requires`.
// List an id twice to require two copies of it. Each combo can be taken once.

import { every, freshShots, layMine } from './parts.js';

export default function (api) {
  const combo = (c) => api.card({ unique: true, ...c });

  combo({ id: 'chain-reaction', name: 'Chain Reaction', requires: ['powder-keg', 'rubber-rounds'],
    desc: 'Your shots explode on every bounce, not just the last one.',
    stats: ['+Explode on each bounce', '+1 bounce'],
    apply(s) { s.bounces += 1; },
    hooks: { onBounce({ game, player, bullet }) {
      if (bullet.explosion) game.blast(bullet.x, bullet.y, game.blastRadius(bullet), game.bulletDamage(bullet) * 0.5, player);
    } } });
  combo({ id: 'trick-shot', name: 'Trick Shot', requires: ['rubber-rounds', 'flat-shot'],
    desc: 'Call the angle. Every bounce makes it worse for them.',
    stats: ['+40% damage per bounce', '+1 bounce'],
    apply(s) { s.bounces += 1; },
    hooks: { onBounce({ bullet }) { bullet.damage *= 1.4; } } });
  combo({ id: 'meteor', name: 'Meteor', requires: ['heavy-slug', 'long-haul'],
    desc: 'Shots that have flown for half a second land with a crater.',
    stats: ['+Blast on long-range hits'],
    apply() {},
    hooks: { onHit({ game, player, victim, bullet }) {
      if (bullet.age >= 0.5) game.blast(victim.x, victim.y, game.blastRadius(bullet, 100), 25, player, { knock: 1.5 });
    } } });
  combo({ id: 'hornet-nest', name: 'Hornet Nest', requires: ['scattergun', 'bloodhound'],
    desc: 'The pellets know where you live.',
    stats: ['+2 pellets', '+Much stronger homing'],
    apply(s) { s.pellets += 2; s.homing += 3; } });
  combo({ id: 'deep-freeze', name: 'Deep Freeze', requires: ['cold-snap', 'venom'],
    desc: 'The chill lasts as long as the poison does.',
    stats: ['+Slow lasts 3s', '+30% damage as poison'],
    apply(s) { s.poison += 0.3; },
    hooks: { onHit({ victim }) { victim.slowT = 3; } } });
  combo({ id: 'blood-toxin', name: 'Blood Toxin', requires: ['leech', 'venom'],
    desc: 'Poison drains them into you.',
    stats: ['+Heal for all poison damage dealt'],
    apply(s) { s.poisonLeech += 1; } });
  combo({ id: 'boomerang', name: 'Boomerang', requires: ['mirror-polish', 'bloodhound'],
    desc: 'Reflected shots hunt down whoever is closest.',
    stats: ['+Reflected shots home in hard'],
    apply() {},
    hooks: { onReflect({ bullet }) { bullet.homing += 6; } } });
  combo({ id: 'phase-bomb', name: 'Phase Bomb', requires: ['blink', 'shockwave'],
    desc: 'Arrive loudly.',
    stats: ['+Explosion where you blink to'],
    apply() {},
    hooks: { onShield({ game, player }) { game.blast(player.x, player.y, 170, 30, player, { knock: 2 }); } } });
  combo({ id: 'cluster-quills', name: 'Cluster Quills', requires: ['porcupine', 'powder-keg'],
    desc: 'Ten quills. Ten explosions.',
    stats: ['+Quills explode on impact'],
    apply() {},
    hooks: { onShield({ game, player }) {
      // Porcupine was picked first, so its quills already exist and are brand new.
      for (const b of game.bullets) if (b.owner === player.id && b.tag === 'quill' && b.age === 0) b.explosion = 75;
    } } });
  combo({ id: 'phoenix-burst', name: 'Phoenix Burst', requires: ['glass-cannon', 'second-wind'],
    desc: 'Killing you once is a mistake.',
    stats: ['+Huge explosion when you revive', '+Instant reload when you revive'],
    apply() {},
    hooks: { onRevive({ game, player }) {
      game.blast(player.x, player.y, 280, 55, player, { knock: 2.5 });
      player.ammo = player.stats.ammo;
    } } });

  // --- second combos for pairs that already have one ---
  combo({ id: 'firecracker', name: 'Firecracker', requires: ['powder-keg', 'rubber-rounds'],
    desc: 'The last bang throws out three more.',
    stats: ['+3 bomblets when a shot lands'],
    apply() {},
    hooks: { onLand({ game, player, bullet }) {
      if (!player || bullet.tag) return;
      for (const turn of [-0.6, 0, 0.6]) {
        game.spawnBullet(player, -Math.PI / 2 + turn, { x: bullet.x, y: bullet.y, speed: 520, tag: 'bomblet',
          damage: bullet.damage * 0.45, size: 5, gravity: 1200, bounces: 0 });
      }
    } } });
  combo({ id: 'brittle', name: 'Brittle', requires: ['cold-snap', 'venom'],
    desc: 'Frozen things break easily.',
    stats: ['+45% damage to slowed enemies'],
    apply() {},
    hooks: { onHit({ game, player, victim, damage, wasSlowed }) {
      if (wasSlowed) game.damage(victim, damage * 0.45, player);
    } } });
  combo({ id: 'feeding-frenzy', name: 'Feeding Frenzy', requires: ['scattergun', 'bloodhound'],
    desc: 'Every pellet that lands puts a shell back in the gun.',
    stats: ['+1 ammo per hit', '+20% fire rate'],
    apply(s) { s.fireCooldown /= 1.2; },
    hooks: { onHit({ player }) { if (player) player.ammo = Math.min(player.stats.ammo, player.ammo + 1); } } });
  combo({ id: 'bunker-buster', name: 'Bunker Buster', requires: ['heavy-slug', 'long-haul'],
    desc: 'Give it room to build up speed and no shield will hold it.',
    stats: ['+After 0.5s of flight, shots break through shields for half damage'],
    apply(s) { s.shieldBreak = 0.5; } });
  combo({ id: 'afterimage', name: 'Afterimage', requires: ['blink', 'shockwave'],
    desc: 'You leave something behind when you blink.',
    stats: ['+Delayed explosion where you blinked from'],
    apply() {},
    hooks: { onShield({ game, player }) {
      const { x, y } = player.blinkFrom ?? player;
      game.addZone({ type: 'bomb', owner: player.id, x, y, r: 160, t: 0.6, onEnd() { game.blast(x, y, 160, 35, player, { knock: 1.8 }); } });
    } } });
  combo({ id: 'grudge', name: 'Grudge', requires: ['glass-cannon', 'second-wind'],
    desc: 'You remember who did that.',
    stats: ['+Double damage after you revive'],
    apply() {},
    hooks: {
      onRevive({ player }) { player.mem.grudge = Math.min(8, (player.mem.grudge ?? 1) * 2); },
      onShoot({ game, player }) { if (player.mem.grudge) for (const b of freshShots(game, player)) b.damage *= player.mem.grudge; },
    } });

  // --- new pairs ---
  combo({ id: 'riposte', name: 'Riposte', requires: ['mirror-polish', 'steady-guard'],
    desc: 'A good block is the start of an attack.',
    stats: ['+Reflecting reloads your gun', '+Reflecting cuts shield cooldown by 60%'],
    apply() {},
    hooks: { onReflect({ player }) { player.ammo = player.stats.ammo; player.shieldCd *= 0.4; } } });
  combo({ id: 'railgun', name: 'Railgun', requires: ['ghost-rounds', 'overcharge'],
    desc: 'Charged shots go straight through the level.',
    stats: ['+Charged shots ignore all terrain', '+Charged shots fly twice as fast, with no drop'],
    apply() {},
    hooks: { onShoot({ game, player }) {
      for (const b of freshShots(game, player)) if (b.charged) { b.ghost = 9; b.vx *= 2; b.vy *= 2; b.g = 0; }
    } } });
  combo({ id: 'minefield', name: 'Minefield', requires: ['mine-layer', 'popcorn'],
    desc: 'Every kernel is a small, angry mine.',
    stats: ['+Kernels leave small mines'],
    apply() {},
    hooks: { onLand({ game, player, bullet }) {
      if (player && bullet.tag === 'kernel') layMine(game, player, { x: bullet.x, y: bullet.y, on: bullet.wall }, { damage: 16, radius: 75 });
    } } });
  combo({ id: 'hunter-mines', name: 'Hunter Mines', requires: ['mine-layer', 'bloodhound'],
    desc: 'They heard you coming. Now they are coming.',
    stats: ['+Mines crawl toward enemies'],
    apply() {} });
  combo({ id: 'berserker', name: 'Berserker', requires: ['adrenaline', 'leech'],
    desc: 'The closer to death, the harder you bite.',
    stats: ['+Below half health: 50% more damage', '+Below half health: heal for that much too'],
    apply() {},
    hooks: { onHit({ game, player, victim, damage }) {
      if (!player?.alive || player === victim || player.hp > player.stats.maxHp / 2) return;
      game.damage(victim, damage * 0.5, player);
      game.heal(player, damage * 0.5);
    } } });
  combo({ id: 'iron-maiden', name: 'Iron Maiden', requires: ['cactus-suit', 'thick-skin'],
    desc: 'Shooting you is a mistake with consequences.',
    stats: ['+Fire 8 spikes whenever you are hit'],
    apply() {},
    hooks: { onHurt({ game, player, attacker }) {
      if (!attacker || attacker === player || !every(game, player, 'spikes', 0.3)) return;
      for (let i = 0; i < 8; i++) {
        const b = game.spawnBullet(player, i / 8 * Math.PI * 2, { damage: 16, size: 4, speed: 800, explosion: 0, tag: 'spike' });
        if (b) b.ownerSafe = true;
      }
    } } });
  combo({ id: 'pinball-moon', name: 'Pinball Moon', requires: ['wrecking-moon', 'rubber-rounds'],
    desc: 'It gets bigger every time it hits something.',
    stats: ['+3 bounces', '+Grows 15% larger and stronger per bounce'],
    apply(s) { s.bounces += 3; },
    hooks: { onBounce({ bullet }) { bullet.r = Math.min(40, bullet.r * 1.15); bullet.damage *= 1.15; } } });
  combo({ id: 'cannonball', name: 'Cannonball', requires: ['recoil-rider', 'ground-pound'],
    desc: 'Launch yourself up. Come down as artillery.',
    stats: ['+Much bigger, stronger slams'],
    apply() {},
    hooks: { onSlam({ game, player }) { game.blast(player.x, player.y + player.stats.size, 270, 38, player, { knock: 3 }); } } });
}
