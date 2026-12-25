// Upgrades that change what a shot does to whatever it hits: players, barrels
// and the level itself. Everything here ignores bullets with a `tag`, so cards
// that spray extra shots do not flood the map.

import { layPatch, stickBomb, thrust } from './parts.js';

const has = (player, id) => !!player?.cards.includes(id);
const heading = (b) => Math.atan2(b.vy, b.vx);
/** Run `lay` wherever a shot touches terrain, bounces included. */
const onTouch = (lay) => {
  const hook = (ctx) => { if (ctx.player && !ctx.bullet.tag) lay(ctx); };
  return { onBounce: hook, onLand: hook };
};

export default function (api) {
  api.card({ id: 'booster-shot', name: 'Booster Shot', desc: 'Straps a tiny rocket to whatever it hits.', rarity: 'uncommon', unique: true,
    stats: ['+Hits blast them away for 0.8s', '+Launches barrels', '-10% damage'],
    apply(s) { s.damage *= 0.9; },
    hooks: {
      onHit({ game, player, victim, bullet }) {
        if (bullet.tag) return;
        const splat = has(player, 'splat'), long = has(player, 'escape-velocity');
        thrust(game, player, victim, { angle: heading(bullet), seconds: long ? 1.5 : 0.8, splat: splat ? 32 : 0 });
      },
      onHitBarrel({ bullet, barrel }) {
        if (barrel.rocket || bullet.tag) return;
        const a = heading(bullet);
        barrel.rocket = { t: 1.1, vx: Math.cos(a) * 820, vy: Math.sin(a) * 820 - 60 };
        barrel.by = bullet.owner;
      },
    } });
  api.card({ id: 'harpoon', name: 'Harpoon', desc: 'Come here.', rarity: 'uncommon', unique: true,
    stats: ['+Hits drag them toward you'],
    apply() {},
    hooks: { onHit({ game, player, victim, bullet }) {
      if (!player || bullet.tag) return;
      const pull = () => {
        if (!player.alive || !victim.alive) return;
        const d = Math.hypot(player.x - victim.x, player.y - victim.y);
        if (d > 120) thrust(game, player, victim, { angle: Math.atan2(player.y - victim.y, player.x - victim.x), seconds: Math.min(0.6, d / 1100), speed: 950, rope: true });
      };
      if (has(player, 'booster-shot')) game.later(has(player, 'escape-velocity') ? 1.5 : 0.8, pull);   // away first, then back
      else pull();
    } } });
  api.card({ id: 'helium-rounds', name: 'Helium Rounds', desc: 'They will come down eventually.', unique: true,
    stats: ['+Hits make them float for 1.2s'],
    apply() {},
    hooks: { onHit({ player, victim, bullet }) {
      if (bullet.tag) return;
      victim.floatT = has(player, 'escape-velocity') ? 2 : 1.2;
      victim.vy = Math.min(victim.vy, -160);
    } } });
  api.card({ id: 'black-ice', name: 'Black Ice', desc: 'Mind your step. They will not.', unique: true,
    stats: ['+Shots leave a sheet of ice for 7s', '+Your side keeps its footing'],
    apply() {},
    hooks: onTouch(({ game, player, bullet }) => {
      const rink = has(player, 'ice-rink');
      layPatch(game, player, bullet, { type: 'ice', r: rink ? 130 : 75, t: 7, onTouch(p, dt) {
        if (game.allied(player, p)) return;
        p.iceT = 0.12;
        if (!rink) return;
        // Brief slips off the ice do not reset the count.
        p.mem.chill = game.roundTick - (p.mem.chillAt ?? -99) > 30 ? dt : p.mem.chill + dt;
        p.mem.chillAt = game.roundTick;
        if (p.mem.chill > 0.9 && game.freeze(p, 1)) p.mem.chill = 0;
      } });
    }) });
  api.card({ id: 'tar-rounds', name: 'Tar Rounds', desc: 'A sticky situation, for sale by the magazine.', unique: true,
    stats: ['+Shots leave tar for 6s', '+Tar slows movement and jumps by 55%'],
    apply() {},
    hooks: onTouch(({ game, player, bullet }) => {
      const lit = has(player, 'inferno');
      layPatch(game, player, bullet, { type: lit ? 'fire' : 'tar', r: lit ? 95 : 65, t: 6, onTouch(p, dt) {
        if (game.allied(player, p)) return;
        p.slowT = Math.max(p.slowT, 0.15); p.slowAmt = Math.max(0.55, p.slowT > 0.15 ? p.slowAmt : 0);
        if (lit) game.damage(p, 30 * dt, player, { quiet: true });
      } });
    }) });
  api.card({ id: 'scorched-earth', name: 'Scorched Earth', desc: 'The floor is now, technically, lava.', rarity: 'uncommon', unique: true,
    stats: ['+Shots set the ground alight for 4s', '+16 damage per second'],
    apply() {},
    hooks: onTouch(({ game, player, bullet }) => {
      if (has(player, 'inferno')) return;   // the burning tar covers it
      layPatch(game, player, bullet, { type: 'fire', r: 55, t: 4, onTouch(p, dt) { if (game.hostile(player, p)) game.damage(p, 16 * dt, player, { quiet: true }); } });
    }) });
  api.card({ id: 'spring-rounds', name: 'Spring Rounds', desc: 'Redecorate with trampolines.', unique: true,
    stats: ['+Shots leave a spring for 12s', '+Springs launch anyone, you included', '+20% damage'],
    apply(s) { s.damage *= 1.2; },
    hooks: onTouch(({ game, player, bullet }) => {
      layPatch(game, player, bullet, { type: 'spring', r: 34, t: 12, onTouch(p) {
        p.vy = -1180; p.rising = false; p.on = -1; p.coyote = 0;
        game.fxAdd({ k: 'bump', x: p.x, y: p.y + p.stats.size, i: p.id });
      } });
    }) });
  api.card({ id: 'sticky-bombs', name: 'Sticky Bombs', desc: 'Shots cling to walls, floors and faces. Then they do not.', rarity: 'rare', unique: true,
    stats: ['+Shots stick and explode after 0.9s', '-30% impact damage'],
    apply(s) { s.damage *= 0.7; },
    hooks: {
      onHit({ game, player, victim, bullet }) { if (player && !bullet.tag) stickBomb(game, player, bullet, victim, has(player, 'special-delivery') ? 2 : 1); },
      onLand({ game, player, bullet }) { if (player && !bullet.tag) stickBomb(game, player, bullet, null); },
    } });
  api.card({ id: 'demolition', name: 'Demolition', desc: 'Load-bearing? Not any more.',
    stats: ['+5x damage to walls and chains', '+45% damage'],
    apply(s) { s.demolition *= 5; s.damage *= 1.45; } });

  // ---------- combos ----------
  const combo = (c) => api.card({ unique: true, apply() {}, ...c });
  combo({ id: 'escape-velocity', name: 'Escape Velocity', requires: ['booster-shot', 'helium-rounds'],
    desc: 'Ground control has lost contact.',
    stats: ['+Rockets burn for 1.5s', '+Floating lasts 2s'] });
  combo({ id: 'splat', name: 'Splat', requires: ['booster-shot', 'battering-ram'],
    desc: 'It is not the flight that hurts.',
    stats: ['+Rocketed enemies take 32 damage when they hit something'] });
  combo({ id: 'ice-rink', name: 'Ice Rink', requires: ['black-ice', 'cold-snap'],
    desc: 'Stay on it too long and you become part of it.',
    stats: ['+Much wider ice', '+Freezes enemies who stay on it'] });
  combo({ id: 'inferno', name: 'Inferno', requires: ['tar-rounds', 'scorched-earth'],
    desc: 'Tar burns. Who knew.',
    stats: ['+Tar is wider and on fire', '+30 damage per second'] });
  combo({ id: 'special-delivery', name: 'Special Delivery', requires: ['harpoon', 'sticky-bombs'],
    desc: 'Signed for on arrival.',
    stats: ['+Bombs stuck to players hit twice as hard', '+Shots home in slightly'],
    apply(s) { s.homing += 1.2; } });
}
