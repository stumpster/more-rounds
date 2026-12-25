import assert from 'node:assert/strict';
import { createRegistry, loadMods } from '../server/registry.js';
import { Game } from '../server/game.js';
import { BTN, newBody, copyBody, stepPlayer, boxHits, TICK } from '../shared/physics.js';
import { chainLine } from '../shared/slab.js';
import { normalizeMap, solidsAt, hazardAt } from '../shared/world.js';
import { fileURLToPath } from 'node:url';

let seed = 7;
const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const reg = createRegistry();
await loadMods(reg, fileURLToPath(new URL('../mods', import.meta.url)));
assert(reg.cards.has('example:parting-gift'), 'example mod loads');

const flat = normalizeMap({ id: 'flat', name: 'flat', hue: 0, spawns: [[400, 778], [1000, 778]], solids: [[0, 800, 1600, 100]] });
/** Two idle humans on a flat floor, already fighting. */
function duel(cardsA = [], cardsB = []) {
  const g = new Game(reg, { random });
  const a = g.addPlayer('A'), b = g.addPlayer('B');
  g.start();
  g.setMap(flat);
  for (const [p, cards, x] of [[a, cardsA, 400], [b, cardsB, 1000]]) {
    p.cards = cards; g.rebuildStats(p);
    Object.assign(p, newBody(x, 778), { hp: p.stats.maxHp, ammo: p.stats.ammo, livesLeft: p.stats.lives });
  }
  g.phase = 'fight'; g.phaseT = 0;
  return { g, a, b };
}
/** Flat floor plus the given moving parts. */
const rig = (g, parts) => { const m = normalizeMap({ ...flat, solids: [[0, 800, 1600, 100]], ...parts }); g.setMap(m); return m; };
const run = (g, n, each) => { for (let i = 0; i < n; i++) { each?.(i); g.tick(); } };

const tests = {
  'basic shot arcs up then falls'() {
    const { g, a } = duel();
    const s = g.spawnBullet(a, -0.6);
    const ys = [];
    run(g, 55, () => ys.push(s.y));
    const top = Math.min(...ys);
    assert(top < ys[0] - 50 && ys.at(-1) > top + 5, `no arc: ${ys[0]} ${top} ${ys.at(-1)}`);
  },
  'shield returns the shot to the shooter'() {
    const { g, a, b } = duel();
    const s = g.spawnBullet(a, -0.29);
    let guarded = false;
    run(g, 120, () => {
      if (!guarded && Math.hypot(s.x - b.x, s.y - b.y) < 110) { g.raiseShield(b); guarded = true; }
    });
    assert(guarded, 'shot never got near the target');
    assert.equal(b.hp, 100);
    assert.equal(a.hp, 65, 'reflected shot should hit the shooter');
  },
  'unshielded shot hurts; expired shield does not help'() {
    const { g, a, b } = duel();
    g.raiseShield(b);
    run(g, 30);
    assert.equal(b.shieldT, 0);
    g.spawnBullet(a, -0.29);
    run(g, 80);
    assert.equal(b.hp, 65);
  },
  'shield has a cooldown and needs a fresh press'() {
    const { g, b } = duel();
    let seq = 0, raised = 0;
    const orig = g.raiseShield.bind(g);
    g.raiseShield = (p) => { raised++; orig(p); };
    run(g, 300, () => g.queueInput(b, ++seq, BTN.SHIELD, 0));
    assert.equal(raised, 1);
  },
  'every loser picks, the winner does not'() {
    const g = new Game(reg, { random });
    const [a, b, c] = ['A', 'B', 'C'].map((n) => g.addPlayer(n));
    g.start(); run(g, 130);
    assert.equal(g.phase, 'fight');
    g.damage(b, 999); g.damage(c, 999);
    run(g, 120);
    assert.equal(g.phase, 'pick');
    assert.equal(a.offers, null);
    assert.equal(b.offers.length, 4); assert.equal(new Set(c.offers).size, 4);
    assert.equal(g.pick(a, 0), false); assert.equal(g.pick(b, 'length'), false); assert.equal(g.pick(b, 9), false);
    assert(g.pick(b, 1)); assert.equal(g.pick(b, 1), false);
    run(g, 2); assert.equal(g.phase, 'pick', 'waits for C');
    assert(g.pick(c, 0)); run(g, 1);
    assert.equal(g.phase, 'countdown');
    assert.deepEqual([a, b, c].map((p) => p.cards.length), [0, 1, 1]);
  },
  'a simultaneous kill is a draw and everyone picks'() {
    const { g, a, b } = duel();
    g.damage(a, 999); g.damage(b, 999); run(g, 120);
    assert.equal(g.phase, 'pick'); assert(a.offers && b.offers); assert.equal(a.wins + b.wins, 0);
  },
  'an unanswered pick times out'() {
    const { g, b } = duel();
    g.damage(b, 999); run(g, 120 + 26 * 60);
    assert.equal(b.cards.length, 1); assert.notEqual(g.phase, 'pick');
  },
  'leaving mid-fight ends the match cleanly'() {
    const { g, a } = duel(); g.removePlayer(a.id); run(g, 5); assert.equal(g.phase, 'lobby');
  },
  'flooding inputs does not make you faster'() {
    const { g, a } = duel(); let seq = 0;
    run(g, 60, () => { for (let i = 0; i < 5; i++) g.queueInput(a, ++seq, BTN.RIGHT, 0); });
    assert(a.x - 400 < 420 * 1.12, `moved ${a.x - 400}`);
  },
  'replaying inputs reproduces the server exactly'() {
    const { g, a } = duel(); const mine = copyBody(a); let seq = 0;
    run(g, 200, (i) => {
      const bits = (i % 50 < 30 ? BTN.RIGHT : BTN.LEFT) | (i % 37 < 12 ? BTN.JUMP : 0);
      g.queueInput(a, ++seq, bits, 0); stepPlayer(mine, bits, a.stats, g.map.solids);
    });
    assert.deepEqual(copyBody(a), mine);
  },
  'maps: spawns are clear, safe for a second, and have ground below'() {
    for (const m of reg.maps.values()) {
      assert(m.spawns.length >= 6, m.id);
      for (const [x, y] of m.spawns) {
        assert(!solidsAt(m, 0).some((s) => boxHits(x, y, 27, s)), `${m.id} spawn ${x},${y} is inside a wall`);
        assert(solidsAt(m, 0).some((s) => x > s.x && x < s.x + s.w && s.y > y), `${m.id} spawn ${x},${y} has no floor`);
        for (let t = 0; t < 60; t++) for (const h of m.hazards.filter((h) => h.r)) {
          const at = hazardAt(h, t); assert(Math.hypot(at.x - x, at.y - y) > h.r + 26, `${m.id} spawn ${x},${y} is hit by a ${h.type} in the first second`);
        }
      }
    }
  },
  'every card works, stacked three deep'() {
    for (const [id, card] of reg.cards) {
      const { g, a, b } = duel([...card.requires, id, id, id]); let seq = 0;
      run(g, 240, (i) => {
        g.queueInput(a, ++seq, BTN.FIRE | (i % 60 === 5 ? BTN.SHIELD : 0) | (i % 40 < 9 ? BTN.JUMP | BTN.RIGHT : 0), -0.25);
      });
      g.damage(a, 1e6); g.damage(a, 1e6); g.damage(a, 1e6); g.damage(a, 1e6);
      for (const v of [a.x, a.y, a.vx, b.x, b.hp, ...g.bullets.flatMap((s) => [s.x, s.y, s.vx])]) assert(Number.isFinite(v), id);
      assert(!g.badMods, `${id} threw`);
    }
  },
  'onRoundStart fires once per owner each round'() {
    const r = createRegistry(); let n = 0;
    r.api.card({ id: 't', name: 't', apply() {}, hooks: { onRoundStart({ player }) { n++; assert(player.alive); } } });
    const g = new Game(r, { random }); const a = g.addPlayer('A'); g.addPlayer('B');
    g.start(); a.cards = ['t']; g.rebuildStats(a); g.startRound();
    assert.equal(n, 1); assert(!g.badMods);
  },
  'combos are offered only with every requirement, then only once'() {
    const { g, a } = duel();
    const offered = (cards, id) => { a.cards = cards; for (let i = 0; i < 300; i++) if (g.rollOffers(a).includes(id)) return true; return false; };
    for (const c of [...reg.cards.values()].filter((c) => c.requires.length)) {
      for (const r of c.requires) assert(reg.cards.has(r), `${c.id} needs unknown ${r}`);
      assert(!offered([], c.id), c.id);
      for (const r of c.requires) assert(!offered(c.requires.filter((x) => x !== r), c.id), `${c.id} without ${r}`);
      assert(offered(c.requires, c.id), `${c.id} never offered`);
      assert(!offered([...c.requires, c.id], c.id), `${c.id} offered twice`);
    }
    const twice = { requires: ['leech', 'leech'] };
    a.cards = ['leech']; assert(!g.meetsRequirements(a, twice));
    a.cards = ['leech', 'leech']; assert(g.meetsRequirements(a, twice));
  },
  'Chain Reaction explodes on every bounce'() {
    const booms = (cards) => {
      const { g, a, b } = duel(cards);
      b.x = 1500; g.spawnBullet(a, 1.3, { speed: 600, bounces: 3 });
      run(g, 400); return g.fx.filter((e) => e.k === 'boom').length;
    };
    assert.equal(booms(['powder-keg', 'rubber-rounds']), 1);
    assert.equal(booms(['powder-keg', 'rubber-rounds', 'chain-reaction']), 4);
  },
  'combo effects do what they say'() {
    const hit = (cards, near = false) => {
      const d = duel(cards); d.a.hp = 20;
      d.g.spawnBullet(d.a, 0, near ? { x: d.b.x - 60, y: d.b.y, gravity: 0 } : { gravity: 0, x: 420, y: 770, speed: 700 });
      run(d.g, 65); return d;
    };
    assert(hit(['cold-snap', 'venom', 'deep-freeze'], true).b.slowT > 1.7);
    assert(hit(['leech', 'venom', 'blood-toxin'], true).a.hp > hit(['leech', 'venom'], true).a.hp + 3);
    assert(hit(['heavy-slug', 'long-haul', 'meteor']).g.fx.some((e) => e.k === 'boom'));
    assert(!hit(['heavy-slug', 'long-haul', 'meteor'], true).g.fx.some((e) => e.k === 'boom'));

    let d = duel(['glass-cannon', 'second-wind', 'phoenix-burst']); d.b.x = 480;
    d.g.damage(d.a, 999); assert(d.a.alive && d.b.hp < 100);
    d = duel(['blink', 'shockwave', 'phase-bomb']); d.g.raiseShield(d.a);
    assert.equal(d.g.fx.filter((e) => e.k === 'boom').length, 2);
    d = duel(['porcupine', 'powder-keg', 'cluster-quills']); d.g.raiseShield(d.a);
    assert.equal(d.g.bullets.filter((b) => b.explosion === 75).length, 10);
    d = duel([], ['mirror-polish', 'bloodhound', 'boomerang']);
    const s = d.g.spawnBullet(d.a, 0); d.g.reflect(s, d.b); assert(s.homing >= 6);
    const t = duel(['rubber-rounds', 'flat-shot', 'trick-shot']); const q = t.g.spawnBullet(t.a, 0); const before = q.damage;
    t.g.bounce(q); assert(Math.abs(q.damage - before * 1.4) < 1e-9);
  },
  'wacky: guns'() {
    let d = duel(['sawed-off']); d.g.shoot(d.a);
    assert.equal(d.g.bullets.length, 9); d.b.x = 1500; run(d.g, 30); assert.equal(d.g.bullets.length, 0, 'short range');
    d = duel(['wrecking-moon']); let s = d.g.spawnBullet(d.a, 0); assert(s.r >= 28); const y = s.y; run(d.g, 20); assert.equal(s.y, y, 'no drop');
    d = duel(['mitosis']); d.g.spawnBullet(d.a, -0.8); run(d.g, 30); assert.equal(d.g.bullets.length, 3);
    d = duel(['yo-yo']); s = d.g.spawnBullet(d.a, -0.8); run(d.g, 40); assert(s.vx < 0 && s.vy > 0);
    d = duel(['popcorn']); d.b.x = 1500; d.g.spawnBullet(d.a, 1.2); run(d.g, 6); assert.equal(d.g.bullets.filter((b) => b.tag === 'kernel').length, 6);
    d = duel(['loaded-dice']); const seen = new Set(); for (let i = 0; i < 8; i++) { d.g.shoot(d.a); seen.add(Math.round(d.g.bullets.at(-1).damage)); d.g.bullets = []; } assert(seen.size > 4);
    d = duel(['recoil-rider']); d.a.aim = Math.PI / 2; d.g.shoot(d.a); assert(d.a.vy < -300);
    d = duel(['switcheroo']); d.g.spawnBullet(d.a, 0, { x: 940, y: 778, gravity: 0 }); run(d.g, 5);
    assert(d.a.x > 900 && d.b.x < 500, 'swapped');
    d = duel(['switcheroo'], ['thick-skin']); d.g.setMap({ ...flat, solids: [...flat.solids, { x: 425, y: 700, w: 50, h: 100 }] });
    assert.equal(d.g.swap(d.a, d.b), false, 'never swaps someone into a wall');
  },
  'wacky: body and shield'() {
    const slam = (bits) => { const d = duel(['ground-pound']); d.a.y = 560; let q = 0; run(d.g, 60, () => d.g.queueInput(d.a, ++q, bits, 0)); return d.g.fx.filter((e) => e.k === 'boom').length; };
    assert.equal(slam(BTN.DOWN), 1);
    const j = duel(['ground-pound']); let q = 0; run(j.g, 90, (i) => j.g.queueInput(j.a, ++q, i < 40 ? BTN.JUMP : 0, 0));
    assert(!j.g.fx.some((e) => e.k === 'boom'), 'a normal jump does not slam');
    let d = duel(['parasol']); d.a.y = 300; q = 0; run(d.g, 60, () => d.g.queueInput(d.a, ++q, BTN.JUMP, 0)); assert(d.a.y < 480);
    d = duel(['cactus-suit']); d.b.x = 440; run(d.g, 30); assert(d.b.hp < 75 && d.b.hp > 50);
    d = duel(['echo-shield', 'field-dressing']); d.a.hp = 10; d.g.raiseShield(d.a);
    let raised = 1, was = true; run(d.g, 200, () => { const on = d.a.shieldT > 0; if (on && !was) raised++; was = on; });
    assert.equal(raised, 2, 'one free echo, not endless'); assert(d.a.shieldCd < 0.8); assert.equal(d.a.hp, 54);
  },
  'riding a platform, and prediction matches the server on it'() {
    const { g, a } = duel(); const c = rig(g, { movers: [{ x: 300, y: 600, w: 200, h: 24, to: [900, 400], seconds: 4 }] });
    a.y = 578; run(g, 5); const mine = copyBody(a); let seq = 0;
    run(g, 115, (i) => {
      const bits = i > 60 && i < 75 ? BTN.JUMP | BTN.RIGHT : 0;
      g.queueInput(a, ++seq, bits, 0); stepPlayer(mine, bits, a.stats, solidsAt(c, g.roundTick + 1, g.broke), []);
    });
    assert.deepEqual(copyBody(a), mine);
    assert(a.x > 900 && a.y < 420, `carried to ${a.x},${a.y}`);
    assert.equal(a.hp, 100);
  },
  'uneven input timing does not slide you off a platform'() {
    const { g, a } = duel(); rig(g, { movers: [{ x: 300, y: 600, w: 200, h: 24, to: [900, 600], seconds: 4 }] });
    a.y = 578; let seq = 0; run(g, 5, () => g.queueInput(a, ++seq, 0, 0));
    const off = a.x - g.solids[1].x;
    run(g, 90, (i) => { if (i % 3 === 0) for (let k = 0; k < 3; k++) g.queueInput(a, ++seq, 0, 0); });
    g.queueInput(a, ++seq, 0, 0); g.tick();
    assert(Math.abs(a.x - g.solids[1].x - off) < 0.01);
  },
  'pistons shove sideways and launch upward'() {
    let { g, a } = duel(); rig(g, { movers: [{ x: 300, y: 740, w: 70, h: 60, to: [450, 740], seconds: 2, mode: 'piston' }] });
    run(g, 70); assert(a.x > 520, `x ${a.x}`); assert.equal(a.hp, 100);
    ({ g, a } = duel()); rig(g, { movers: [{ x: 340, y: 796, w: 120, h: 70, to: [340, 700], seconds: 2, mode: 'piston' }] });
    a.y = 774; let top = 999; run(g, 100, () => { top = Math.min(top, a.y); }); assert(top < 600, `top ${top}`);
  },
  'chains: lose one and it swings, lose both and it falls'() {
    const { g, a, b } = duel(); b.x = 1400; rig(g, { hanging: [{ x: 600, y: 300, w: 200, h: 24, chainHp: 60 }] });
    const shoot = (x) => { g.spawnBullet(a, 0, { x: x - 40, y: 150, gravity: 0 }); run(g, 4); };
    shoot(614); assert.deepEqual(g.chains[0], [25, 60]); assert(!g.solids[1].rot, 'level while both hold');
    shoot(614); assert.deepEqual(g.chains[0], [0, 60]);
    let steep = 0, left = 0, right = 0;
    run(g, 240, () => { const s = g.solids[1]; steep = Math.max(steep, s.s * s.s); left = Math.max(left, 786 - s.cx); right = Math.max(right, s.cx - 786);
      const l = chainLine(g.map.hanging[0], 1, s); assert(Math.hypot(l.bx - l.ax, l.by - l.ay) < 303, 'chain does not stretch'); });
    assert(steep > 0.95, 'tips to vertical'); assert(right > 15, `swings past the chain (${right})`); assert(left > 50);
    run(g, 2500); const s = g.solids[1]; assert(Math.abs(s.cx - 786) < 20 && Math.abs(s.c) < 0.2, `hangs straight down in the end: ${s.cx} ${s.c}`);
    g.phase = 'fight'; g.blast(786, 150, 80, 99, a); run(g, 150);
    assert(g.solids[1].cy > 670 && g.solids[1].cy < 800, `lands on the floor: ${g.solids[1].cy}`);
  },
  'losing both chains at once drops it flat and crushes'() {
    const { g, a, b } = duel(); rig(g, { hanging: [{ x: 900, y: 500, w: 200, h: 24, chainHp: 60 }] });
    g.blast(1000, 300, 200, 99, a); run(g, 120);
    assert(Math.abs(g.solids[1].y - 776) < 1.5, `y ${g.solids[1].y}`); assert.equal(b.hp, 60, 'crushed once');
    assert(!g.solids.some((s) => boxHits(b.x, b.y, b.stats.size, s)), 'and squeezed out');
  },
  'swinging platform: rider and prediction agree with the server'() {
    const { g, a } = duel(); const c = rig(g, { hanging: [{ x: 300, y: 500, w: 260, h: 24, chainHp: 60 }] });
    a.x = 480; a.y = 478; run(g, 3); g.hurtChains(99, 314, 200, 8); const mine = copyBody(a); let seq = 0, rode = 0;
    run(g, 150, (i) => {
      const bits = i > 40 && i < 60 ? BTN.JUMP | BTN.LEFT : i > 60 ? BTN.LEFT : 0;
      g.queueInput(a, ++seq, bits, 0); stepPlayer(mine, bits, a.stats, solidsAt(c, g.roundTick + 1, g.broke), []);
      if (a.on === 1 && g.solids[1].rot) rode++;
    });
    assert.deepEqual(copyBody(a), mine); assert(rode > 3, `rode ${rode}`);
  },
  'bullets bounce off a tilted platform'() {
    const { g, a, b } = duel(); b.x = 1500; rig(g, { hanging: [{ x: 600, y: 300, w: 200, h: 24, chainHp: 60 }] });
    g.hurtChains(99, 614, 150, 8); run(g, 25); const s = g.solids[1]; assert(s.rot && Math.abs(s.s) > 0.3);
    const q = g.spawnBullet(a, Math.PI / 2, { x: s.cx, y: s.cy - 60, gravity: 0, bounces: 1 }); run(g, 8);
    assert(!q.dead && Math.abs(q.vx) > 100, `vx ${q.vx}`);
  },
  'broken platforms on every map come to rest or fall away'() {
    for (const m of reg.maps.values()) m.hanging.forEach((h, i) => { for (const order of [[5, 900], [900, 5], [5, 40], [40, 5], [5, -1], [-1, 5]]) {
      const br = m.hanging.map((o) => o.chains.map(() => -1)); br[i] = order; const n = m.solids.length + m.movers.length + i;
      for (let t = 0; t < 3000; t += 50) { const s = solidsAt(m, t, br)[n]; assert(Number.isFinite(s.cx + s.cy + s.c) && Math.abs(s.cx - 800) < 1500, `${m.id} ${order} t${t}`); }
      const s = solidsAt(m, 5000, br)[n]; assert(s.gone || Math.abs(s.vx) + Math.abs(s.vy) < 1, `${m.id} ${order} still moving`);
    } });
  },
  'shielding the pit costs nothing and still throws you up'() {
    for (const [shield, hp] of [[false, 80], [true, 100]]) {
      const { g, a } = duel(); g.setMap(normalizeMap({ ...flat, solids: [[900, 800, 400, 100]] }));
      a.y = 880; let top = 999; run(g, 60, (i) => { if (shield && i === 15) g.raiseShield(a); top = Math.min(top, a.y); });
      assert.equal(a.hp, hp); assert(top < 650, `thrown to ${top}`);
    }
  },
  'friendly fire: your shot can come back and hit you'() {
    const up = (cards, rules = {}, each) => { const d = duel(cards); d.g.rules = { ...d.g.rules, ...rules }; d.a.hp = 90; d.a.aim = -Math.PI / 2;
      const s = d.g.spawnBullet(d.a, -Math.PI / 2, { speed: 500 }); run(d.g, 90, () => each?.(d, s)); return d; };
    assert.equal(up([]).a.hp, 55);
    assert.equal(up([], { friendlyFire: 0 }).a.hp, 90);
    const leech = up(['leech']).a; assert.equal(leech.hp, 55, 'no lifesteal from yourself');
    let blocked = false;
    assert.equal(up([], {}, (d, s) => { if (!blocked && s.vy > 0 && d.a.y - s.y < 100) { blocked = true; d.g.raiseShield(d.a); } }).a.hp, 90, 'shield stops it');
    for (const id of ['yo-yo', 'wrecking-moon', 'scattergun', 'porcupine']) {
      const d = duel([id]); d.b.x = 1590; d.b.y = 300; d.a.y = 400; d.g.setMap(normalizeMap({ ...flat, solids: [[0, 422, 1600, 20]] }));
      d.a.aim = 0; d.g.shoot(d.a); run(d.g, 8); assert.equal(d.a.hp, 100, `${id} hurt its owner at the muzzle`);
      if (id === 'yo-yo') { run(d.g, 70); assert.equal(d.a.hp, 100); }
    }
  },
  'hazards: saw and spikes hurt, bumper only bounces, shield blocks damage, fan lifts'() {
    let d = duel(); rig(d.g, { hazards: [{ type: 'saw', x: 380, y: 800 }] }); run(d.g, 2); assert.equal(d.a.hp, 70); assert(d.a.vx > 0);
    run(d.g, 10); assert.equal(d.a.hp, 70, 'not every tick');
    d = duel(); rig(d.g, { hazards: [{ type: 'spikes', x: 380, y: 782, w: 60 }] }); run(d.g, 1); assert.equal(d.a.hp, 75); assert(d.a.vy < -500);
    d = duel(); rig(d.g, { hazards: [{ type: 'bumper', x: 400, y: 800 }] }); run(d.g, 1); assert.equal(d.a.hp, 100); assert(d.a.vy < -600);
    d = duel(); rig(d.g, { hazards: [{ type: 'saw', x: 380, y: 800 }] }); d.g.raiseShield(d.a); run(d.g, 1); assert.equal(d.a.hp, 100);
    d = duel(); rig(d.g, { hazards: [{ type: 'fan', x: 300, y: 300, w: 200, h: 500 }] }); run(d.g, 60); assert(d.a.y < 450, `y ${d.a.y}`);
  },
  'nobody is ever left stuck in a wall, on any map'() {
    for (const m of reg.maps.values()) {
      const g = new Game(reg, { random }); for (let i = 0; i < 6; i++) g.addPlayer(`B${i}`, true); g.start(); g.setMap(m);
      g.players.forEach((p, i) => { p.stats.maxHp = p.hp = 1e9; Object.assign(p, newBody(...m.spawns[i])); });
      g.rules = { ...g.rules, suddenDeathAfter: 1e9 }; g.phase = 'fight'; g.phaseT = 0; let stuck = 0;
      const drop = m.hanging.map((h, k) => [200 + k * 150, 700 + k * 150]);
      run(g, 1800, (t) => { drop.forEach((d, k) => d.forEach((when, c) => { if (t === when) { g.chains[k][c] = 0; g.broke[k][c] = g.roundTick; } }));
        for (const p of g.players) if (g.solids.some((s) => boxHits(p.x, p.y, p.stats.size - 1, s))) stuck++; });
      assert(stuck < 10, `${m.id}: ${stuck} stuck player-ticks`);
      for (const p of g.players) assert(Number.isFinite(p.x + p.y + p.vx + p.vy), m.id);
    }
  },
  'full bot matches finish on every seed'() {
    for (let s = 1; s <= 6; s++) {
      seed = s * 991;
      const g = new Game(reg, { random });
      for (let i = 0; i < 2 + s % 4; i++) g.addPlayer(`B${i}`, true);
      g.start();
      let n = 0, cost = Date.now();
      while (g.phase !== 'matchEnd') { g.tick(); g.fx = []; assert(++n < 60 * 60 * 40, `stuck in ${g.phase}`); }
      console.log(`     ${g.players.length} bots: ${g.roundNo} rounds, ${Math.round(n * TICK / g.roundNo)}s each, ${((Date.now() - cost) / n).toFixed(3)}ms/tick`);
      assert.equal(Math.max(...g.players.map((p) => p.wins)), 5);
      assert(!g.badMods);
    }
  },
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); }
}
process.exit(failed ? 1 : 0);
