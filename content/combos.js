// Combo upgrades: only offered once a player owns every card in `requires`.
// List an id twice to require two copies of it. Each combo can be taken once.

export default function (api) {
  const combo = (c) => api.card({ unique: true, ...c });

  combo({ id: 'chain-reaction', name: 'Chain Reaction', requires: ['powder-keg', 'rubber-rounds'],
    desc: 'Your shots explode on every bounce, not just the last one.',
    stats: ['+Explode on each bounce', '+1 bounce'],
    apply(s) { s.bounces += 1; },
    hooks: { onBounce({ game, player, bullet }) {
      if (bullet.explosion) game.blast(bullet.x, bullet.y, bullet.explosion, game.bulletDamage(bullet) * 0.5, player);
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
      if (bullet.age >= 0.5) game.blast(victim.x, victim.y, 140, 25, player, { knock: 1.5 });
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
}
