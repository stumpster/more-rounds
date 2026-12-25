// Mythics: combos of combos. Never offered. The moment a player owns both
// combos in `requires`, the mythic is theirs. One mythic per player, for good.

import { every, freshShots, nearestEnemy, thrust } from './parts.js';

export default function (api) {
  const mythic = (c) => api.card({ kind: 'mythic', unique: true, ...c });

  mythic({ id: 'perpetual-motion', name: 'Perpetual Motion', requires: ['chain-reaction', 'trick-shot'],
    desc: 'Your shots never stop. They bounce off everything, even the edges of the world, faster and harder each time.',
    stats: ['+Endless bounces for 7s', '+Speed and damage grow with each bounce'],
    apply(s) { s.bounces = 999; },
    hooks: {
      onShoot({ game, player }) { for (const b of freshShots(game, player)) b.caged = b.ownerSafe = true; },
      onBounce({ bullet, player }) {
        const grow = Math.hypot(bullet.vx, bullet.vy) < 2200 ? 1.1 : 1;
        bullet.vx *= grow; bullet.vy *= grow;
        if (player) bullet.damage = Math.min(bullet.damage * 1.1, player.stats.damage * 4);
      },
    } });

  mythic({ id: 'carpet-bomb', name: 'Carpet Bomb', requires: ['chain-reaction', 'cluster-quills'],
    desc: 'Your shield scatters bouncing bombs across the whole map.',
    stats: ['+Quills bounce 5 times, exploding each time'],
    apply() {},
    hooks: { onShield({ game, player }) {
      for (const b of game.bullets) {
        if (b.owner === player.id && b.tag === 'quill' && b.age === 0) { b.bounces = 5; b.explosion = 95; b.damage = 24; b.ownerSafe = true; }
      }
    } } });

  mythic({ id: 'the-hive', name: 'The Hive', requires: ['hornet-nest', 'boomerang'],
    desc: 'Shots that miss come home and circle you, eating enemy bullets. Shield to send them all out hunting.',
    stats: ['+Up to 14 orbiting hornets', '+Shield launches the swarm'],
    apply() {},
    hooks: {
      onLand({ game, player, bullet }) {
        if (!player?.alive || bullet.tag) return;
        const n = game.zones.filter((z) => z.type === 'bee' && z.owner === player.id).length;
        if (n >= 14) return;
        game.addZone({ type: 'bee', owner: player.id, x: player.x, y: player.y, r: 6, t: 999, angle: n * 2.4,
          onTick({ zone }) {
            if (!player.alive) { zone.dead = true; return; }
            const a = zone.angle + game.roundTick / 60 * 3, d = player.stats.size + 38;
            zone.x = player.x + Math.cos(a) * d;
            zone.y = player.y + Math.sin(a) * d;
            const prey = game.bullets.find((b) => !b.dead && game.hostile(player, game.player(b.owner)) && Math.hypot(b.x - zone.x, b.y - zone.y) < b.r + 14);
            if (prey) { game.killBullet(prey); zone.dead = true; game.fxAdd({ k: 'tick', x: zone.x, y: zone.y, c: player.color }); }
          } });
      },
      onShield({ game, player }) {
        for (const z of game.zones) {
          if (z.type !== 'bee' || z.owner !== player.id || z.dead) continue;
          z.dead = true;
          const foe = nearestEnemy(game, player, z);
          const b = game.spawnBullet(player, foe ? Math.atan2(foe.y - z.y, foe.x - z.x) : player.aim,
            { x: z.x, y: z.y, tag: 'bee', speed: 720, gravity: 0, homing: 7, damage: Math.max(12, player.stats.damage), size: 5 });
          if (b) { b.ownerSafe = true; b.ghost = 0.3; }   // hornets may launch from inside the floor
        }
      },
    } });

  mythic({ id: 'absolute-zero', name: 'Absolute Zero', requires: ['deep-freeze', 'blood-toxin'],
    desc: 'Hit someone who is already poisoned and they freeze solid. The poison jumps to anyone near them.',
    stats: ['+Freeze for 1.5s', '+Contagious poison'],
    apply() {},
    hooks: {
      onHit({ game, player, victim }) {
        if (player && victim.dots.some((d) => d.by === player.id && d.t < 2.85)) game.freeze(victim, 1.5);
      },
      onTick({ game, player }) {
        for (const sick of game.players) {
          const dot = sick.alive && sick.dots.find((d) => d.by === player.id && d.t > 0.2);
          if (!dot) continue;
          for (const o of game.players) {
            if (!o.alive || game.allied(player, o) || o === sick || o.dots.some((d) => d.by === player.id)) continue;
            if (Math.hypot(o.x - sick.x, o.y - sick.y) < 160) o.dots.push({ ...dot });
          }
        }
      },
    } });

  const meteors = ({ game, player, bullet }) => {
    if (!player || bullet.tag || !every(game, player, 'meteors', 0.45)) return;
    for (const [i, off] of [[0, 0], [1, -110], [2, 110]]) {
      const x = bullet.x + off;
      game.addZone({ type: 'meteor', owner: player.id, x, y: bullet.y, r: 125, t: 1 + i * 0.14,
        onEnd({ zone }) { game.blast(zone.x, zone.y, 125, 42, player, { knock: 1.6 }); game.hurtChains(999, zone.x, zone.y, 125); } });
    }
  };
  mythic({ id: 'extinction-event', name: 'Extinction Event', requires: ['meteor', 'chain-reaction'],
    desc: 'Wherever your shots come down, the sky follows.',
    stats: ['+3 meteors where shots land', '+Meteors snap chains'],
    apply() {},
    hooks: { onLand: meteors, onHit: meteors } });

  mythic({ id: 'event-horizon', name: 'Event Horizon', requires: ['phase-bomb', 'boomerang'],
    desc: 'Where you vanish, a black hole opens. It drags everything in, then goes off.',
    stats: ['+Black hole on shield', '+55 damage collapse after 2s'],
    apply() {},
    hooks: { onShield({ game, player }) {
      const at = player.blinkFrom ?? player;
      const reach = 430;
      game.addZone({ type: 'hole', owner: player.id, x: at.x, y: at.y, r: 46, t: 2,
        onTick({ zone, dt }) {
          const pull = (o, force) => {
            const dx = zone.x - o.x, dy = zone.y - o.y, d = Math.hypot(dx, dy);
            if (d > reach || d < 8) return;
            const f = force * (1 - 0.6 * d / reach) * dt / d;
            o.vx += dx * f; o.vy += dy * f;
          };
          for (const o of game.players) if (o.alive && game.hostile(player, o)) pull(o, 5200);
          for (const b of game.bullets) if (game.hostile(player, game.player(b.owner))) pull(b, 9000);
        },
        onEnd({ zone }) { game.blast(zone.x, zone.y, 230, 55, player, { knock: 2.4 }); } });
    } } });

  mythic({ id: 'undying-sun', name: 'Undying Sun', requires: ['phoenix-burst', 'phase-bomb'],
    desc: 'Kill them and they come back as a star. Hold jump to fly.',
    stats: ['+Revive as a sun for 4s', '+Invincible, flying, burning', '+First kill as the sun earns a life'],
    apply() {},
    hooks: {
      onRevive({ player }) { player.sunT = player.flyT = 4; },
      onTick({ game, player, dt }) {
        if (!(player.sunT > 0)) return;
        for (const o of game.players) {
          if (game.hostile(player, o) && o.alive && Math.hypot(o.x - player.x, o.y - player.y) < 150 + o.stats.size) game.damage(o, 65 * dt, player, { quiet: true });
        }
      },
      onKill({ player }) {
        if (player.sunT > 0 && !player.mem.sunLife) { player.mem.sunLife = true; player.livesLeft++; }
      },
    } });

  // ---------- reachable in four picks: both combos share the same two cards ----------

  mythic({ id: 'supernova', name: 'Supernova', requires: ['chain-reaction', 'firecracker'],
    desc: 'Every explosion you cause is only the warning. A bigger one follows.',
    stats: ['+Explosions repeat, 60% larger'],
    apply() {},
    hooks: { onBlast({ game, player, x, y, radius, damage }) {
      if (game.zones.filter((z) => z.type === 'bomb' && z.owner === player.id).length >= 12) return;
      const r = Math.min(360, radius * 1.6);
      game.addZone({ type: 'bomb', owner: player.id, x, y, r, t: 0.55, onEnd() { game.blast(x, y, r, damage * 0.9, player, { echo: true }); } });
    } } });

  mythic({ id: 'eternal-winter', name: 'Eternal Winter', requires: ['deep-freeze', 'brittle'],
    desc: 'The cold no longer needs you to hit anyone.',
    stats: ['+All enemies are always slowed', '+Brittle applies to every hit'],
    apply() {},
    hooks: { onTick({ game, player }) {
      for (const o of game.players) {
        if (!o.alive || game.allied(player, o) || o.slowT > 0.2) continue;
        o.slowAmt = 0.4;
        o.slowT = 0.35;
      }
    } } });

  mythic({ id: 'endless-swarm', name: 'Endless Swarm', requires: ['hornet-nest', 'feeding-frenzy'],
    desc: 'You have forgotten what reloading is.',
    stats: ['+Infinite ammo', '+Double fire rate', '+3 pellets'],
    apply(s) { s.fireCooldown /= 2; s.pellets += 3; },
    hooks: { onTick({ player }) { player.ammo = player.stats.ammo; } } });

  const strike = ({ game, player, bullet }) => {
    if (!player || bullet.tag || !every(game, player, 'strike', 0.25)) return;
    game.addZone({ type: 'beam', owner: player.id, x: bullet.x, y: bullet.y, r: 48, t: 0.75,
      onEnd({ zone }) {
        game.fxAdd({ k: 'beam', x: zone.x, r: 48 });
        for (const o of game.players) {
          if (game.allied(player, o) || !o.alive || Math.abs(o.x - zone.x) > 48 + o.stats.size * 0.7) continue;
          o.vy = -520;
          game.damage(o, 48, player, { pierceShield: true });
        }
      } });
  };
  mythic({ id: 'orbital-strike', name: 'Orbital Strike', requires: ['meteor', 'bunker-buster'],
    desc: 'Your shots are just the targeting laser.',
    stats: ['+Sky beam wherever shots land or hit', '+Ignores shields and terrain'],
    apply() {},
    hooks: { onLand: strike, onHit: strike } });

  mythic({ id: 'everywhere-at-once', name: 'Everywhere at Once', requires: ['phase-bomb', 'afterimage'],
    desc: 'Blink. Blink. Blink. They will never know which one was you.',
    stats: ['+80% shorter shield cooldown'],
    apply(s) { s.shieldCooldown *= 0.2; } });

  mythic({ id: 'unfinished-business', name: 'Unfinished Business', requires: ['phoenix-burst', 'grudge'],
    desc: 'They have to kill you four times. You get angrier every time.',
    stats: ['+2 more extra lives', '+Damage doubles with each revive'],
    apply(s) { s.lives += 2; } });

  // ---------- the long way round ----------

  mythic({ id: 'untouchable', name: 'Untouchable', requires: ['riposte', 'boomerang'],
    desc: 'You no longer need to raise your shield. It knows.',
    stats: ['+Automatically reflects a shot every 1.6s'],
    apply(s) { s.autoParry = 1.6; } });

  mythic({ id: 'final-word', name: 'The Final Word', requires: ['railgun', 'bunker-buster'],
    desc: 'Nothing stops it. Not walls. Not shields. Not distance.',
    stats: ['+All shots pass through terrain', '+Shots break through shields for half damage', '+Double bullet speed', '+30% damage'],
    apply(s) { s.ghost = 9; s.shieldBreak = 0.001; s.bulletSpeed *= 2; s.bulletGravity = 0; s.damage *= 1.3; } });

  mythic({ id: 'infestation', name: 'Infestation', requires: ['minefield', 'hunter-mines'],
    desc: 'Set one off and two more crawl out.',
    stats: ['+Mines last all round', '+Mines multiply when they explode'],
    apply() {} });

  mythic({ id: 'colossus', name: 'Colossus', requires: ['iron-maiden', 'berserker'],
    desc: 'You are the final boss now.',
    stats: ['+150% max HP', '+Barely moved by hits', '+Crushing touch', '-Much bigger body'],
    apply(s) { s.maxHp *= 2.5; s.size *= 1.35; s.poise += 4; },
    hooks: { onTick({ game, player, dt }) {
      for (const o of game.players) {
        if (game.allied(player, o) || !o.alive || Math.hypot(o.x - player.x, o.y - player.y) > o.stats.size + player.stats.size + 10) continue;
        game.damage(o, 110 * dt, player, { quiet: true });
        o.vx += Math.sign(o.x - player.x || 1) * 3500 * dt;
      }
    } } });

  // ---------- one for every combo that used to lead nowhere ----------

  mythic({ id: 'crash-landing', name: 'Crash Landing', requires: ['escape-velocity', 'splat'],
    desc: 'You do not shoot people. You launch them at other people.',
    stats: ['+Rocketed enemies explode when they hit something', '+45 damage to everyone near the crash', '+Rockets fly 40% faster'],
    apply() {} });   // see booster-shot in impact.js

  mythic({ id: 'hell-freezes-over', name: 'Hell Freezes Over', requires: ['ice-rink', 'inferno'],
    desc: 'All of the ground is on fire. It is also ice. Try jumping.',
    stats: ['+Enemies burn and slip on any ground', '+Standing on it for 1.5s freezes them solid'],
    apply() {},
    hooks: { onTick({ game, player, dt }) {
      if (!player.alive) return;
      for (const o of game.players) {
        if (!o.alive || game.allied(player, o)) continue;
        const key = `hell${player.id}`;
        if (o.on < 0) { o.mem[key] = Math.max(0, (o.mem[key] ?? 0) - dt * 2); continue; }   // jumping cools them off
        o.iceT = 0.12;
        game.damage(o, 11 * dt, player, { quiet: true });
        o.mem[key] = (o.mem[key] ?? 0) + dt;
        if (o.mem[key] > 1.5) { o.mem[key] = 0; game.freeze(o, 1); }
        if (every(game, o, `${key}fx`, 0.25)) game.addZone({ type: 'fire', owner: player.id, x: o.x, y: o.y + o.stats.size, r: 26, t: 0.5, on: o.on });
      }
    } } });

  mythic({ id: 'moonfall', name: 'Moonfall', requires: ['cannonball', 'pinball-moon'],
    desc: 'You land. Then the moons do.',
    stats: ['+Slams throw out 6 giant moons', '+Moons bounce 3 times, exploding each time'],
    apply() {},
    hooks: {
      onSlam({ game, player }) {
        if (!every(game, player, 'moonfall', 0.5)) return;
        for (let i = 0; i < 6; i++) {
          const b = game.spawnBullet(player, -Math.PI * (0.1 + 0.16 * i), { x: player.x, y: player.y - 12, tag: 'moon', speed: 900, size: 24, gravity: 1300, damage: 26, bounces: 3, explosion: 0, homing: 0 });
          if (b) b.ownerSafe = true;
        }
      },
      onBounce({ game, player, bullet }) { if (player && bullet.tag === 'moon') game.blast(bullet.x, bullet.y, 105, 18, player); },
    } });

  mythic({ id: 'chain-letter', name: 'Chain Letter', requires: ['special-delivery', 'hunter-mines'],
    desc: 'Forward this bomb to two people or receive bad luck.',
    stats: ['+Bombs post copies to the 2 nearest enemies when they explode', '+Copies are passed on twice more'],
    apply() {} });   // see stickBomb in parts.js

  mythic({ id: 'gravity-check', name: 'Gravity Check', requires: ['escape-velocity', 'cannonball'],
    desc: 'Shield, and everyone else goes up. Then everyone else comes down.',
    stats: ['+Shielding lifts all enemies, then slams them down', '+35 damage on landing', '+At most once every 4s'],
    apply() {},
    hooks: { onShield({ game, player }) {
      if (!every(game, player, 'gravity', 4)) return;
      for (const o of game.players) {
        if (!o.alive || game.allied(player, o) || o.shieldT > 0) continue;   // a shield keeps them grounded
        o.floatT = 0.7;
        o.vy = -620; o.on = -1;
        game.later(0.7, () => { if (o.alive) thrust(game, player, o, { angle: Math.PI / 2, seconds: 0.8, speed: 1500, splat: 35 }); });
      }
    } } });
}
