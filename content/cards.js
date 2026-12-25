// Built-in upgrades. These use exactly the same api as files in /mods.
// `stats` lines are display text: a leading "+" shows as a buff, "-" as a drawback.

export default function (api) {
  const card = api.card;

  // --- gun ---
  card({ id: 'heavy-slug', name: 'Heavy Slug', desc: 'One big shot that means it.',
    stats: ['+80% damage', '+Bigger bullets', '-25% bullet speed'],
    apply(s) { s.damage *= 1.8; s.bulletSize += 5; s.bulletSpeed *= 0.75; } });
  card({ id: 'flat-shot', name: 'Flat Shot', desc: 'Less arc, more line.',
    stats: ['+50% bullet speed', '+Half bullet drop'],
    apply(s) { s.bulletSpeed *= 1.5; s.bulletGravity *= 0.5; } });
  card({ id: 'scattergun', name: 'Scattergun', desc: 'Point it at the general area.', rarity: 'uncommon',
    stats: ['+4 pellets per shot', '-55% damage each', '-Slower reload'],
    apply(s) { s.pellets += 4; s.spread += 0.3; s.damage *= 0.45; s.reloadTime += 0.3; } });
  card({ id: 'double-tap', name: 'Double Tap', desc: 'Every trigger pull fires again.', rarity: 'uncommon',
    stats: ['+1 burst shot', '-5% damage'],
    apply(s) { s.burst += 1; s.damage *= 0.95; s.spread += 0.04; } });
  card({ id: 'rubber-rounds', name: 'Rubber Rounds', desc: 'Walls are suggestions.',
    stats: ['+2 bounces', '+15% damage'],
    apply(s) { s.bounces += 2; s.damage *= 1.15; } });
  card({ id: 'big-mag', name: 'Big Mag', desc: 'Keep clicking.',
    stats: ['+6 ammo', '+35% fire rate', '-Slower reload'],
    apply(s) { s.ammo += 6; s.fireCooldown /= 1.35; s.reloadTime += 0.25; } });
  card({ id: 'quick-hands', name: 'Quick Hands', desc: 'Reload before they notice.',
    stats: ['+50% faster reload', '+45% fire rate'],
    apply(s) { s.reloadTime *= 0.5; s.fireCooldown /= 1.45; } });
  card({ id: 'bloodhound', name: 'Bloodhound', desc: 'Shots bend toward the nearest enemy.', rarity: 'rare',
    stats: ['+Homing bullets', '-20% damage', '-25% bullet speed'],
    apply(s) { s.homing += 2.6; s.damage *= 0.8; s.bulletSpeed *= 0.75; } });
  card({ id: 'powder-keg', name: 'Powder Keg', desc: 'Shots explode on impact. The harder the shot hits, the bigger the blast.', rarity: 'uncommon',
    stats: ['+Explosive bullets', '-Slower fire rate'],
    apply(s) { s.explosion += s.explosion ? 40 : 95; s.fireCooldown *= 1.4; } });
  card({ id: 'long-haul', name: 'Long Haul', desc: 'The farther it flies, the harder it lands.',
    stats: ['+90% damage per second of flight'],
    apply(s) { s.growth += 0.9; } });
  card({ id: 'leech', name: 'Leech', desc: 'Your pain, my gain.',
    stats: ['+50% lifesteal', '+15 max HP'],
    apply(s) { s.lifesteal += 0.5; s.maxHp += 15; } });
  card({ id: 'venom', name: 'Venom', desc: 'The hit is only the start. Poison ignores shields.',
    stats: ['+70% damage as poison', '-10% damage'],
    apply(s) { s.poison += 0.7; s.damage *= 0.9; } });
  card({ id: 'cold-snap', name: 'Cold Snap', desc: 'Hits slow the target for 1.5s.',
    stats: ['+45% slow', '+10% damage'],
    apply(s) { s.slow = 1 - (1 - s.slow) * 0.55; s.damage *= 1.1; } });
  card({ id: 'battering-ram', name: 'Battering Ram', desc: 'Send them to the pit.',
    stats: ['+150% knockback', '+20% damage'],
    apply(s) { s.knockback += 1.5; s.damage *= 1.2; } });

  // --- body ---
  card({ id: 'thick-skin', name: 'Thick Skin', desc: 'More of you to shoot. A lot more.',
    stats: ['+70% max HP', '-Bigger body'],
    apply(s) { s.maxHp *= 1.7; s.size *= 1.15; } });
  card({ id: 'pocket-size', name: 'Pocket Size', desc: 'Hard to hit, easy to lose.',
    stats: ['+Much smaller body', '+25% move speed', '-10% max HP'],
    apply(s) { s.size *= 0.7; s.moveSpeed *= 1.25; s.maxHp *= 0.9; } });
  card({ id: 'spring-heels', name: 'Spring Heels', desc: 'The floor is optional.',
    stats: ['+1 air jump', '+20% jump height', '+10% move speed'],
    apply(s) { s.jumps += 1; s.jumpSpeed *= 1.095; s.moveSpeed *= 1.1; } });
  card({ id: 'featherweight', name: 'Featherweight', desc: 'Hang in the air. Aim from there.',
    stats: ['+40% move speed', '+Floaty gravity', '+15 max HP'],
    apply(s) { s.moveSpeed *= 1.4; s.gravityScale *= 0.75; s.maxHp += 15; } });
  card({ id: 'glass-cannon', name: 'Glass Cannon', desc: 'End it before they do.', rarity: 'uncommon',
    stats: ['+110% damage', '-45% max HP'],
    apply(s) { s.damage *= 2.1; s.maxHp *= 0.55; } });
  card({ id: 'second-wind', name: 'Second Wind', desc: 'Death is a setback.', rarity: 'rare',
    stats: ['+1 extra life at half HP', '-20% max HP'],
    apply(s) { s.lives += 1; s.maxHp *= 0.8; } });
  card({ id: 'slow-mend', name: 'Slow Mend', desc: 'Hide. Heal. Return.',
    stats: ['+8 HP per second'],
    apply(s) { s.regen += 8; } });

  // --- shield ---
  card({ id: 'mirror-polish', name: 'Mirror Polish', desc: 'Return to sender, with interest.',
    stats: ['+75% power on reflected shots', '+Wider shield'],
    apply(s) { s.reflectPower += 0.75; s.shieldRadius += 14; } });
  card({ id: 'steady-guard', name: 'Steady Guard', desc: 'Always one block ahead.',
    stats: ['+35% shorter shield cooldown', '+0.1s shield time'],
    apply(s) { s.shieldCooldown *= 0.65; s.shieldTime += 0.1; } });
  card({ id: 'shockwave', name: 'Shockwave', desc: 'Your shield blasts nearby enemies away.', rarity: 'uncommon',
    stats: ['+Shield knockback pulse', '+20 max HP'],
    apply(s) { s.maxHp += 20; },
    hooks: { onShield({ game, player }) {
      game.blast(player.x, player.y, 190, 18, player, { knock: 3.5 });
    } } });
  card({ id: 'blink', name: 'Blink', desc: 'Shielding teleports you toward your aim.', rarity: 'rare',
    stats: ['+Teleport on shield'],
    apply() {},
    hooks: { onShield({ game, player }) { game.teleport(player, player.aim, 240); } } });
  card({ id: 'porcupine', name: 'Porcupine', desc: 'Shielding fires a ring of quills.', rarity: 'uncommon',
    stats: ['+10 quills on shield', '-Slightly slower shield'],
    apply(s) { s.shieldCooldown += 0.4; },
    hooks: { onShield({ game, player }) {
      for (let i = 0; i < 10; i++) {
        game.spawnBullet(player, i / 10 * Math.PI * 2, { damage: 14, size: 4, speed: 750, explosion: 0, tag: 'quill' });
      }
    } } });
  card({ id: 'field-dressing', name: 'Field Dressing', desc: 'A moment of cover, a moment to heal.',
    stats: ['+30 HP on shield'],
    apply() {},
    hooks: { onShield({ game, player }) { game.heal(player, 30); } } });
  card({ id: 'reload-drill', name: 'Reload Drill', desc: 'Shielding tops up your magazine.',
    stats: ['+Instant reload on shield', '+2 ammo', '+15% shorter shield cooldown'],
    apply(s) { s.ammo += 2; s.shieldCooldown *= 0.85; },
    hooks: { onShield({ player }) { player.ammo = player.stats.ammo; } } });
}
