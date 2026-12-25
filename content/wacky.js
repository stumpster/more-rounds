// Upgrades that change how you play rather than how hard you hit.

export default function (api) {
  const card = (c) => api.card({ rarity: 'uncommon', ...c });

  // --- gun ---
  card({ id: 'sawed-off', name: 'Sawed-Off', desc: 'Your gun is now a shotgun. Introduce yourself in person.',
    stats: ['+8 pellets', '+More knockback', '-Shots vanish after a short distance', '-62% damage each'],
    apply(s) { s.pellets += 8; s.spread += 0.7; s.damage *= 0.38; s.knockback += 0.5; s.range = 240; } });
  card({ id: 'wrecking-moon', name: 'Wrecking Moon', desc: 'A huge, slow orb that ignores gravity.',
    stats: ['+Enormous bullets', '+No bullet drop', '+30% damage', '-55% bullet speed'],
    apply(s) { s.bulletSize += 22; s.bulletGravity = 0; s.damage *= 1.3; s.bulletSpeed *= 0.45; } });
  card({ id: 'mitosis', name: 'Mitosis', desc: 'One shot becomes three in midair.',
    stats: ['+Shots split in flight', '-37% damage after splitting'],
    apply() {},
    hooks: { onBulletTick({ game, player, bullet }) {
      if (!player || bullet.tag || bullet.age < 0.2) return;
      bullet.dead = true;
      const angle = Math.atan2(bullet.vy, bullet.vx), speed = Math.hypot(bullet.vx, bullet.vy);
      for (const turn of [-0.2, 0, 0.2]) {
        game.spawnBullet(player, angle + turn, { x: bullet.x, y: bullet.y, speed, tag: 'split',
          damage: bullet.damage * 0.63, size: Math.max(3, bullet.r * 0.75), gravity: bullet.g, bounces: bullet.bounces, shieldBounces: bullet.shieldBounces });
      }
    } } });
  card({ id: 'yo-yo', name: 'Yo-Yo', desc: 'Shots turn around and come back. Miss them twice, hit them once.',
    stats: ['+Shots return, and cannot hurt you', '+No bullet drop', '+50% damage'],
    apply(s) { s.bulletGravity = 0; s.damage *= 1.5; },
    hooks: { onBulletTick({ bullet }) {
      if (bullet.returned || bullet.age < 0.5) return;
      bullet.returned = bullet.ownerSafe = true;
      bullet.vx *= -1;
      bullet.vy *= -1;
    } } });
  card({ id: 'popcorn', name: 'Popcorn', desc: 'Shots that land on terrain pop into bouncing kernels.',
    stats: ['+6 kernels where shots land'],
    apply() {},
    hooks: { onLand({ game, player, bullet }) {
      if (!player || bullet.tag) return;
      for (let i = 0; i < 6; i++) {
        game.spawnBullet(player, -Math.PI / 2 + (i - 2.5) * 0.4, { x: bullet.x, y: bullet.y, speed: 480, tag: 'kernel',
          damage: bullet.damage * 0.35, size: 4, gravity: 1100, bounces: 1, explosion: 0 });
      }
    } } });
  card({ id: 'loaded-dice', name: 'Loaded Dice', desc: 'Every shot is a gamble. Bigger means better.',
    stats: ['+Each shot deals 0.4x to 3.75x damage'],
    apply() {},
    hooks: { onShoot({ game, player }) {
      for (const b of game.bullets) {
        if (b.owner !== player.id || b.age > 0 || b.tag) continue;
        const roll = 0.4 + game.random() ** 1.5 * 3.35;
        b.damage *= roll;
        b.r = Math.min(40, b.r * (0.6 + roll * 0.5));
      }
    } } });
  card({ id: 'switcheroo', name: 'Switcheroo', desc: 'Hit someone and you trade places. Mind the pit.', rarity: 'rare',
    stats: ['+Swap positions on hit', '+40% damage'],
    apply(s) { s.damage *= 1.4; },
    hooks: { onHit({ game, player, victim }) { game.swap(player, victim); } } });
  card({ id: 'recoil-rider', name: 'Recoil Rider', desc: 'The gun kicks so hard it is also your vehicle.',
    stats: ['+Massive recoil', '+2 ammo', '+15% damage'],
    apply(s) { s.recoil += 18; s.ammo += 2; s.damage *= 1.15; } });

  // --- body ---
  card({ id: 'ground-pound', name: 'Ground Pound', desc: 'Hold S as you fall to slam down with a shockwave.',
    stats: ['+Blast on hard landings'],
    apply() {},
    hooks: { onTick({ game, player }) {
      // An ordinary jump lands at about 800, so this needs a fast fall or a long drop.
      if (player.fallSpeed > 950 && player.on >= 0) {
        game.blast(player.x, player.y + player.stats.size, 170, 28, player, { knock: 2 });
        game.run(player.hooks, 'onSlam', { player });
      }
      player.fallSpeed = player.vy;
    } } });
  card({ id: 'parasol', name: 'Parasol', desc: 'Hold jump to drift down like you have all day.', unique: true,
    stats: ['+Glide while holding jump', '+25% move speed', '+15 max HP'],
    apply(s) { s.glide = 1; s.moveSpeed *= 1.25; s.maxHp += 15; } });
  card({ id: 'cactus-suit', name: 'Cactus Suit', desc: 'Hugs are now an attack.',
    stats: ['+Touching enemies hurts them', '+25 max HP'],
    apply(s) { s.maxHp += 25; },
    hooks: { onTick({ game, player, dt }) {
      for (const o of game.players) {
        if (game.allied(player, o) || !o.alive) continue;
        if (Math.hypot(o.x - player.x, o.y - player.y) < o.stats.size + player.stats.size + 8) {
          game.damage(o, 70 * dt, player, { quiet: true });
        }
      }
    } } });

  // --- shield ---
  card({ id: 'echo-shield', name: 'Echo Shield', desc: 'A second shield follows for free. It triggers your shield upgrades too.',
    stats: ['+Free extra shield after 0.9s', '+15% shorter shield cooldown'],
    apply(s) { s.shieldEcho += 1; s.shieldCooldown *= 0.85; } });
}
