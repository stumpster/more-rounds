import assert from 'node:assert/strict';
import { createRegistry, loadMods } from '../server/registry.js';
import { Game } from '../server/game.js';
import { BTN, newBody, copyBody, stepPlayer, boxHits, TICK } from '../shared/physics.js';
import { chainLine } from '../shared/slab.js';
import { normalizeMap, solidsAt, hazardAt, pitAt, fansAt } from '../shared/world.js';
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { tension } = await import('../public/music.js');
import { ROASTS } from '../content/roasts.js';
import { newTally, buildReport } from '../server/tally.js';
import { TEAMS } from '../shared/teams.js';
import { nearestEnemy } from '../content/parts.js';
import { EMOTES } from '../shared/emotes.js';
import { record, replayScene, warp, wipe } from '../public/replay.js';
import { STYLES } from '../public/faces.js';
import { INTRO_STYLES } from '../public/intro.js';
import { HATS as DRAWN_HATS, drawHat } from '../public/hats.js';
import { playOfTheGame } from '../public/replay.js';
import { POTG_TITLE, playAt, potgCuts, runTime } from '../shared/cuts.js';
import { Reel } from '../server/reel.js';
import { CAST, EYES, HATS, INTROS, MOUTHS } from '../content/cast.js';
import { markFor } from '../public/marks.js';
import { fileURLToPath } from 'node:url';

let seed = 7;
const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const reg = createRegistry();
reg.rules.playOfTheGame = 0;
reg.rules.killCamSeconds = 0;   // likewise
reg.rules.introSeconds = 0;   // tests start straight into round 1; the intro has its own test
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
/** Every card needed to end up with `id`, in a valid pick order. */
const parts = (id) => [...new Set(reg.cards.get(id).requires.flatMap((r) => [...parts(r), r]))];
const full = (id) => [...parts(id), id];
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
    assert.equal(a.hp, 72, 'reflected shot should hit the shooter');
  },
  'shield hugs the body unless upgraded, and still stops shots at any speed'() {
    const at = (cards, gap) => { const { g, b } = duel([], cards), s = g.spawnBullet(g.players[0], 0, { x: b.x - b.stats.size - gap, y: b.y, speed: 0, gravity: 0 }); g.raiseShield(b); run(g, 1); return s.owner === b.id; };
    assert(!at([], 15)); assert(at([], 5)); assert(at(['mirror-polish'], 15)); assert(!at(['mirror-polish'], 45));
    for (const speed of [400, 1000, 2500, 4000]) for (let off = 0; off < 40; off += 9) { const { g, a, b } = duel(), s = g.spawnBullet(a, 0, { x: 700 + off, y: b.y, speed, gravity: 0 }); run(g, 90, () => { b.shieldT = 0.2; }); assert.equal(b.hp, b.stats.maxHp, `${speed}`); assert(s.shieldBounces > 0, `reflected at ${speed}`); }
  },
  'unshielded shot hurts; expired shield does not help'() {
    const { g, a, b } = duel();
    g.raiseShield(b);
    run(g, 30);
    assert.equal(b.shieldT, 0);
    g.spawnBullet(a, -0.29);
    run(g, 80);
    assert.equal(b.hp, 72);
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
    assert.equal(b.offers.length, 3); assert.equal(new Set(b.offers).size, 3); assert.equal(c.offers, null, 'one at a time');
    assert.deepEqual([g.state().turn.id, g.state().turn.chosen, g.state().turn.next], [b.id, null, [c.id]]); assert.equal(g.pick(c, 0), false, 'not your turn');
    assert.equal(g.pick(a, 0), false); assert.equal(g.pick(b, 'length'), false); assert.equal(g.pick(b, 9), false);
    assert(g.pick(b, 1)); assert.equal(g.pick(b, 1), false);
    run(g, 30); assert.equal(g.state().turn.chosen, 1, 'everyone sees what B took'); assert.equal(c.offers, null); run(g, 50); assert.equal(g.turn.id, c.id); assert.equal(g.phase, 'pick', 'waits for C');
    assert(g.pick(c, 0)); run(g, 75);
    assert.equal(g.phase, 'countdown');
    assert.deepEqual([a, b, c].map((p) => p.cards.length), [0, 1, 1]);
  },
  'a simultaneous kill is a draw and everyone picks'() {
    const { g, a, b } = duel();
    g.damage(a, 999); g.damage(b, 999); run(g, 120);
    assert.equal(g.phase, 'pick'); assert.equal(+!!a.offers + !!b.offers, 1); assert.equal(g.pickQueue.length, 1); assert.equal(a.wins + b.wins, 0);
  },
  'an unanswered pick times out'() {
    const { g, b } = duel();
    g.damage(b, 999); run(g, 120 + 18 * 60);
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
    for (const id of reg.cards.keys()) {
      const { g, a, b } = duel([...parts(id), id, id, id]); let seq = 0;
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
    for (const c of [...reg.cards.values()].filter((c) => c.kind === 'combo')) {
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
    d = duel(['wrecking-moon']); let s = d.g.spawnBullet(d.a, 0); assert(s.r >= 25); const y = s.y; run(d.g, 20); assert.equal(s.y, y, 'no drop');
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
    assert.equal(raised, 2, 'one free echo, not endless'); assert(d.a.shieldCd < 0.8); assert.equal(d.a.hp, 70);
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
    shoot(614); assert.deepEqual(g.chains[0], [32, 60]); assert(!g.solids[1].rot, 'level while both hold');
    shoot(614); shoot(614); assert.deepEqual(g.chains[0], [0, 60]);
    let steep = 0, left = 0, right = 0;
    run(g, 240, () => { const s = g.solids[1]; steep = Math.max(steep, s.s * s.s); left = Math.max(left, 786 - s.cx); right = Math.max(right, s.cx - 786);
      const l = chainLine(g.map, 0, 1, g.solids); assert(Math.hypot(l.bx - l.ax, l.by - l.ay) < 303, 'chain does not stretch'); });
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
    assert.equal(up([]).a.hp, 62);
    assert.equal(up([], { friendlyFire: 0 }).a.hp, 90);
    const leech = up(['leech']).a; assert.equal(leech.hp, 62, 'no lifesteal from yourself');
    let blocked = false;
    assert.equal(up([], {}, (d, s) => { if (!blocked && s.vy > 0 && d.a.y - s.y < 100) { blocked = true; d.g.raiseShield(d.a); } }).a.hp, 90, 'shield stops it');
    for (const id of ['yo-yo', 'wrecking-moon', 'scattergun', 'porcupine']) {
      const d = duel([id]); d.b.x = 1590; d.b.y = 300; d.a.y = 400; d.g.setMap(normalizeMap({ ...flat, solids: [[0, 422, 1600, 20]] }));
      d.a.aim = 0; d.g.shoot(d.a); run(d.g, 8); assert.equal(d.a.hp, 100, `${id} hurt its owner at the muzzle`);
      if (id === 'yo-yo') { run(d.g, 70); assert.equal(d.a.hp, 100); }
    }
  },
  'platforms chained to platforms follow the one above'() {
    const parts = { solids: [], hanging: [{ x: 500, y: 200, w: 300, h: 24 }, { x: 550, y: 400, w: 200, h: 24, on: 0 }, { x: 580, y: 560, w: 140, h: 24, on: 1 }] };
    const m = normalizeMap({ ...flat, ...parts }), no = () => [[-1, -1], [-1, -1], [-1, -1]];
    const taut = (br, t) => { const s = solidsAt(m, t, br); return [1, 2].flatMap((i) => [0, 1].filter((c) => br[i][c] < 0 || br[i][c] >= t).map((c) => { const l = chainLine(m, i, c, s); return Math.hypot(l.ax - l.bx, l.ay - l.by) - (m.hanging[i].y - m.hanging[i].top); })); };
    let br = no(); br[1][0] = 10;                       // cut the middle: top stays, bottom follows
    assert.equal(solidsAt(m, 200, br)[0].y, 200); assert(solidsAt(m, 40, br)[1].rot && solidsAt(m, 40, br)[2].rot);
    br = no(); br[0][0] = 10;                           // cut the top: all swing, no chain stretches
    for (let t = 0; t < 900; t += 7) for (const over of taut(br, t)) assert(over < 6, `stretched ${over} at ${t}`);
    assert(solidsAt(m, 60, br).every((s) => s.rot));
    br[0][1] = 200; assert(solidsAt(m, 500, br).every((s) => s.gone), 'all fall together');
    // Learning about a break later must give the same answer as knowing it from the start.
    const live = normalizeMap({ ...flat, ...parts }), seen = no(), all = [[0, 0, 20], [2, 1, 75], [1, 1, 140], [0, 1, 300]];
    for (let t = 0; t < 420; t++) { solidsAt(live, t, seen); for (const [i, c, when] of all) if (when === t) seen[i][c] = t; }
    const fresh = normalizeMap({ ...flat, ...parts });
    for (const t of [50, 100, 200, 299, 310, 340]) assert.deepEqual(solidsAt(live, t, seen), solidsAt(fresh, t, seen), `t${t}`);
    assert.throws(() => normalizeMap({ ...flat, solids: [], hanging: [{ x: 0, y: 200, w: 100, h: 24, on: 0 }] }), /earlier/);
  },
  'mythics: awarded free on completing both combos, never offered'() {
    const mythics = [...reg.cards.values()].filter((c) => c.kind === 'mythic'); assert.equal(mythics.length, 22);
    const used = new Set(mythics.flatMap((m) => m.requires)); assert.deepEqual([...reg.cards.values()].filter((c) => c.kind === 'combo' && !used.has(c.id)).map((c) => c.id), [], 'every combo leads to a mythic');
    let quick = 0;
    for (const m of mythics) {
      assert(m.requires.length === 2 && m.requires.every((r) => reg.cards.get(r)?.kind === 'combo'), m.id);
      const list = parts(m.id); if (list.length === 4) quick++;
      const { g, a } = duel(); g.phase = 'pick';
      list.forEach((id, i) => { a.offers = [id]; assert(g.pick(a, 0)); assert.equal(a.cards.includes(m.id), i === list.length - 1, `${m.id} after ${id}`); });
      assert(g.mythics.some((x) => x.card === m.id && x.player === a.id));
      for (let i = 0; i < 40; i++) assert(!g.rollOffers(a).some((id) => reg.cards.get(id).kind === 'mythic'));
    }
    assert.equal(quick, 6, 'reachable in four picks');
  },
  'one mythic each: no second award, hint or boost'() {
    const { g, a, b } = duel(); g.phase = 'pick'; const cat = Object.fromEntries(reg.cards), mythics = (p) => p.cards.filter((id) => cat[id].kind === 'mythic'), take = (p, id) => { p.offers = [id]; assert(g.pick(p, 0)); };
    a.cards = [...full('supernova'), 'flat-shot']; assert.equal(g.mythicPieces(a).size, 0); assert.deepEqual(markFor('trick-shot', a.cards, cat), null); take(a, 'trick-shot'); assert.deepEqual(mythics(a), ['supernova']);
    b.cards = [...parts('supernova'), 'flat-shot'].filter((id) => id !== 'chain-reaction'); b.cards.push('trick-shot'); take(b, 'chain-reaction'); assert.equal(mythics(b).length, 1, 'two completed at once gives one'); assert.equal(g.mythics.filter((m) => m.player === b.id).length, 1);
  },
  'the five newest mythics'() {
    let d = duel(full('crash-landing')); rig(d.g, { solids: [[0, 800, 1600, 100], [1200, 300, 60, 500]] }); d.g.spawnBullet(d.a, 0, { x: 940, y: 778, gravity: 0, damage: 1 }); run(d.g, 60); assert(d.b.hp < 100 - 1 - 32 - 30, `crash ${d.b.hp}`);
    d = duel(full('hell-freezes-over')); run(d.g, 60); assert(d.b.hp < 92 && d.b.hp > 85, `${d.b.hp}`); assert.equal(d.a.hp, d.a.stats.maxHp); assert(d.b.iceT > 0 && !d.b.frozenT); run(d.g, 45); assert(d.b.frozenT > 0); assert(d.g.zones.length < 6);
    d = duel(full('hell-freezes-over')); d.b.y = 200; const hp = d.b.hp; run(d.g, 10); assert.equal(d.b.hp, hp, 'safe in the air');
    d = duel(full('moonfall')); d.b.x = 1500; d.a.y = 100; d.a.vy = 1300; run(d.g, 60); assert(d.g.fx.filter((e) => e.k === 'boom').length >= 2, 'both slams'); const moons = d.g.bullets.filter((q) => q.tag === 'moon'); assert(moons.length > 0 && moons.length <= 6, `${moons.length} moons`); run(d.g, 200); assert(d.g.fx.filter((e) => e.k === 'boom').length >= 6, 'they explode as they bounce'); assert.equal(d.a.hp, d.a.stats.maxHp);
    d = duel(full('chain-letter')); d.b.stats.maxHp = d.b.hp = 1e6; d.g.spawnBullet(d.a, 0, { x: 940, y: 778, gravity: 0 }); run(d.g, 300, () => { d.b.x = 1000; d.b.vx = 0; }); assert.equal(d.g.fx.filter((e) => e.k === 'boom').length, 4, 'posted three times, then stops'); assert.equal(d.g.zones.filter((z) => z.type === 'sticky').length, 0);
    d = duel(full('gravity-check')); d.g.raiseShield(d.a); run(d.g, 30); assert(d.b.y < 600, `lifted to ${d.b.y}`); assert.equal(d.b.hp, 100); run(d.g, 60); assert(d.b.y > 760); assert.equal(d.b.hp, 65); d.a.shieldCd = 0; d.g.raiseShield(d.a); run(d.g, 5); assert(d.b.y > 700, 'not again so soon');
    d = duel(full('gravity-check')); d.g.raiseShield(d.b); d.g.raiseShield(d.a); run(d.g, 10); assert(d.b.y > 770, 'shield holds them down');
  },
  'randomize look: all of it changes, stays unique, lobby only'() {
    const g = new Game(reg, { random }); for (let i = 0; i < 5; i++) g.addPlayer(`P${i}`); const p = g.players[0];
    for (let i = 0; i < 50; i++) { const was = { ...p.face, color: p.color }; assert(g.restyle(p)); for (const k of ['eyes', 'mouth', 'hat']) { assert.notEqual(p.face[k], was[k]); assert.equal(new Set(g.players.map((o) => o.face[k])).size, 5); } assert.notEqual(p.color, was.color); assert.equal(new Set(g.players.map((o) => o.color)).size, 5); }
    g.configure({ teams: 2 }); g.restyle(p); assert(TEAMS[p.team - 1].shades.includes(p.color), 'keeps the team colour'); g.configure({ teams: 0 }); const face = p.face; g.start(); assert(!g.restyle(p)); assert.equal(p.face, face);
  },
  'every normal card is equally likely to be offered'() {
    const { g, a } = duel(), n = {}, normal = [...reg.cards.values()].filter((c) => c.kind === 'normal'); for (let i = 0; i < 12000; i++) for (const id of g.rollOffers(a)) n[id] = (n[id] ?? 0) + 1;
    const mean = 12000 * g.rules.cardsOffered / normal.length; assert.equal(Object.keys(n).length, normal.length); for (const c of normal) assert(Math.abs(n[c.id] / mean - 1) < 0.2, `${c.id}: ${n[c.id]} of ${mean}`);
    assert.throws(() => createRegistry().api.card({ id: 'x', name: 'X', apply() {}, kind: 'rare' }), /unknown kind/);
  },
  'missing mythic pieces are offered far more often'() {
    const { g, a } = duel(); const rate = (cards, id) => { a.cards = cards; let n = 0; for (let i = 0; i < 1500; i++) n += g.rollOffers(a).includes(id); return n / 1500; };
    const before = rate(['powder-keg', 'rubber-rounds'], 'flat-shot'), after = rate(['powder-keg', 'rubber-rounds', 'chain-reaction'], 'flat-shot');
    assert(after > before * 1.7, `${before} -> ${after}`); console.log(`     flat-shot offered ${Math.round(before * 100)}% -> ${Math.round(after * 100)}% once Chain Reaction is owned`);
  },
  'new upgrades and combos'() {
    let d = duel(['ghost-rounds']); rig(d.g, { solids: [[0, 800, 1600, 100], [500, 600, 40, 200]] }); d.a.aim = 0; d.b.x = 700; d.g.spawnBullet(d.a, 0, { gravity: 0 }); run(d.g, 25); assert(d.b.hp < 100, 'through the wall');
    d = duel(['overcharge']); run(d.g, 70); d.g.shoot(d.a); assert(d.g.bullets[0].damage > 60); d.g.shoot(d.a); assert.equal(d.g.bullets[1].damage, 28);
    d = duel(['mine-layer']); d.b.x = 1500; d.g.spawnBullet(d.a, 1.2); run(d.g, 60); assert.equal(d.g.zones.length, 1); d.b.x = d.g.zones[0].x; d.b.y = 778; run(d.g, 3); assert.equal(d.g.zones.length, 0); assert(d.b.hp < 100);
    d = duel(full('firecracker')); d.b.x = 1500; d.g.spawnBullet(d.a, 1.2, { bounces: 0 }); run(d.g, 4); assert.equal(d.g.bullets.filter((b) => b.tag === 'bomblet').length, 3);
    const hurt = (cards, set) => { const e = duel(cards); set?.(e); e.g.spawnBullet(e.a, 0, { x: 940, y: 778, gravity: 0 }); run(e.g, 3); return 100 - e.b.hp; };
    assert(hurt(full('brittle'), (e) => { e.b.slowT = 1; e.b.slowAmt = 0.4; }) > hurt(full('brittle')) * 1.4);
    assert(hurt(full('berserker'), (e) => { e.a.hp = 20; }) > hurt(full('berserker')) * 1.4);
    d = duel(full('bunker-buster')); let s = d.g.spawnBullet(d.a, 0, { x: 940, y: 778, gravity: 0 }); s.age = 0.6; d.g.raiseShield(d.b); run(d.g, 3); assert(d.b.hp < 100 && s.owner === d.a.id);
    d = duel(full('grudge')); d.g.damage(d.a, 999); d.g.shoot(d.a); assert(d.g.bullets[0].damage > d.a.stats.damage * 1.9);
    d = duel(full('hunter-mines')); d.b.x = 700; d.g.addZone; const m = (d.g.spawnBullet(d.a, 1.2), run(d.g, 10), d.g.zones[0]); const x = m.x; run(d.g, 60); assert(m.x > x + 40, 'crawls');
    d = duel([], full('iron-maiden')); d.g.damage(d.b, 5, d.a); assert.equal(d.g.bullets.length, 8);
    d = duel(full('railgun')); run(d.g, 70); d.g.shoot(d.a); assert(d.g.bullets[0].ghost === 9 && d.g.bullets[0].g === 0);
  },
  'mythic effects'() {
    let d = duel(full('perpetual-motion')); d.b.x = 1500; d.b.hp = 1e9; d.a.aim = -1; d.g.shoot(d.a); let s = d.g.bullets[0]; run(d.g, 300, () => { d.b.x = s.x < 800 ? 1560 : 40; d.b.y = 778; }); assert(!s.dead, 'still going'); assert(s.damage <= d.a.stats.damage * 4 && s.damage > 100);
    d = duel(full('carpet-bomb')); d.b.x = 1500; d.g.raiseShield(d.a); run(d.g, 200); assert(d.g.fx.filter((e) => e.k === 'boom').length > 15);
    d = duel(full('the-hive')); d.b.x = 1500; d.g.spawnBullet(d.a, 1.2); run(d.g, 5); assert.equal(d.g.zones.filter((z) => z.type === 'bee').length, 1);
    d.b.x = 700; run(d.g, 3); d.g.raiseShield(d.a); assert.equal(d.g.bullets.filter((b) => b.tag === 'bee').length, 1); run(d.g, 90); assert(d.b.hp < 100);
    d = duel(full('absolute-zero')); const hit = () => { d.g.spawnBullet(d.a, 0, { x: d.b.x - 60, y: d.b.y, gravity: 0, damage: 5 }); run(d.g, 3); };
    hit(); assert.equal(d.b.frozenT, 0); run(d.g, 20); hit(); assert(d.b.frozenT > 1); const fx = d.b.x; run(d.g, 120); hit(); assert.equal(d.b.frozenT, 0, 'immune after thawing');
    d = duel(full('extinction-event')); d.b.x = 1500; d.g.spawnBullet(d.a, 1.2, { bounces: 0 }); run(d.g, 4); assert.equal(d.g.zones.filter((z) => z.type === 'meteor').length, 3); d.b.x = d.g.zones[0].x; run(d.g, 90); assert(d.b.hp < 60);
    d = duel(full('event-horizon')); d.a.aim = Math.PI; d.b.x = 650; d.g.raiseShield(d.a); run(d.g, 60); assert(d.b.x < 560, `pulled to ${d.b.x}`); run(d.g, 80); assert(d.b.hp < 60);
    d = duel(full('undying-sun')); d.b.x = 1500; d.g.damage(d.a, 999); assert(d.a.sunT > 3.9 && d.g.damage(d.a, 50) === 0); d.b.x = 480; d.b.hp = 10; const lives = d.a.livesLeft; run(d.g, 40); assert(!d.b.alive && d.a.livesLeft === lives + 1);
    d = duel(full('supernova')); d.g.blast(800, 400, 100, 10, d.a); run(d.g, 60); assert.equal(d.g.fx.filter((e) => e.k === 'boom').length, 2, 'repeats once');
    d = duel(full('eternal-winter')); run(d.g, 5); assert(d.b.slowT > 0 && !d.a.slowT);
    d = duel(full('endless-swarm')); let q = 0; d.b.hp = 1e9; run(d.g, 120, () => d.g.queueInput(d.a, ++q, BTN.FIRE, -1)); assert.equal(d.a.ammo, d.a.stats.ammo - (d.a.fireCd === d.a.stats.fireCooldown ? 1 : 0));
    d = duel(full('orbital-strike')); d.b.x = 1500; d.g.spawnBullet(d.a, 1.2); run(d.g, 5); d.b.x = d.g.zones[0].x; run(d.g, 38); d.g.raiseShield(d.b); run(d.g, 8); assert.equal(d.b.hp, 52, 'through a shield');
    assert(duel(full('everywhere-at-once')).a.stats.shieldCooldown <= 0.8); assert.equal(duel(full('unfinished-business')).a.stats.lives, 3);
    d = duel([], full('untouchable')); s = d.g.spawnBullet(d.a, 0, { x: 940, y: 778, gravity: 0 }); run(d.g, 3); assert.equal(s.owner, d.b.id); assert.equal(d.b.hp, d.b.stats.maxHp);
    d = duel(full('final-word')); s = d.g.spawnBullet(d.a, 0, { x: 940, y: 778 }); d.g.raiseShield(d.b); run(d.g, 2); assert(d.b.hp < 70 && s.owner === d.a.id);
    d = duel(full('infestation')); d.b.x = 1500; d.g.spawnBullet(d.a, 1.2, { bounces: 0 }).tag = undefined; run(d.g, 45); const mines = d.g.zones.filter((z) => z.type === 'mine').length; assert(mines >= 1); d.b.x = d.g.zones.find((z) => z.type === 'mine').x; run(d.g, 2); assert(d.g.zones.length > mines);
    d = duel(full('colossus')); assert(d.a.stats.maxHp > 350); d.b.x = d.a.x + d.a.stats.size + 20; run(d.g, 10); assert(d.b.hp < 95);
  },
  'frozen and flying players are predicted exactly'() {
    const { g, a } = duel(); g.freeze(a, 0.5); const mine = copyBody(a); let seq = 0;
    run(g, 120, (i) => { if (i === 50) a.flyT = mine.flyT = 1; const bits = BTN.RIGHT | (i % 9 ? BTN.JUMP : 0); g.queueInput(a, ++seq, bits, 0); stepPlayer(mine, bits, a.stats, g.map.solids); });
    assert.deepEqual(copyBody(a), mine); assert(a.y < 500);
  },
  'sudden death: the pit rises, and always ends the round'() {
    const { g, a, b } = duel(['slow-mend', 'everywhere-at-once'], ['slow-mend', 'steady-guard']); g.rules = { ...g.rules, suddenDeathAfter: 1 };
    run(g, 60); assert.equal(g.pitY, 900); assert.equal(a.hp, a.stats.maxHp); run(g, 60 * 5); assert(Math.abs(g.pitY - 800) < 2, `${g.pitY}`);
    let q = 0, n = 0; const mine = copyBody(a); let same = true;
    while (g.phase === 'fight' && ++n < 60 * 120) {
      const bits = (n % 20 < 12 ? BTN.JUMP : 0) | (n % 12 < 2 ? BTN.SHIELD : 0); g.queueInput(a, ++q, bits, 0); g.queueInput(b, q, bits, 0);
      if (n < 200 && a.alive) { stepPlayer(mine, bits, a.stats, g.map.solids, [], pitAt(g.roundTick + 1, 1)); g.tick(); same &&= JSON.stringify(copyBody(a)) === JSON.stringify(mine); } else g.tick();
    }
    assert(same, 'client predicts the rising pit'); assert.notEqual(g.phase, 'fight', 'shields and healing cannot stall forever'); assert(g.pitY < 700);
  },
  'nobody can get under ground that reaches the bottom'() {
    const { g, a } = duel(); g.setMap(normalizeMap({ ...flat, solids: [[500, 700, 600, 200]] })); a.y = 850; a.x = 450; let q = 0, pits = 0;
    run(g, 60, () => { g.queueInput(a, ++q, BTN.RIGHT, 0); }); pits = g.fx.filter((e) => e.k === 'pit').length; assert.equal(pits, 1);
  },
  'music tension rises as health drops'() {
    const at = (hp, extra = {}) => tension({ ph: 'fight', p: hp.map((h, i) => ({ i, h, al: h > 0 ? 1 : 0 })), ...extra }, () => 100);
    const run = [[100, 100], [65, 100], [65, 65], [30, 65], [30, 30], [5, 5]].map((h) => at(h));
    assert(run[0] < 0.15 && run.at(-1) > 0.95, String(run)); assert(run.every((v, i) => !i || v > run[i - 1]), String(run));
    assert(at([100, 0, 0, 100]) > at([100, 100, 100, 100]) + 0.2, 'deaths count');
    assert.equal(at([100, 100], { sd: 1 }), 1); assert.equal(at([5, 5], { ph: 'pick' }), 0);
  },
  'explosion size follows the damage of the shot'() {
    const size = (cards, opts) => { const { g, a } = duel(['powder-keg', ...cards]); const s = g.spawnBullet(a, 1.2, opts); s.explosion = 95; while (!s.dead) g.tick(); return g.fx.find((e) => e.k === 'boom').r; };
    assert(Math.abs(size([], { damage: 28 }) - 95) < 1e-9); assert(Math.abs(size([], { damage: 112 }) - 190) < 1e-9);
    assert(size([]) < size(['heavy-slug']) && size(['heavy-slug']) < size(['heavy-slug', 'glass-cannon']));
    assert(size(['scattergun']) < size([])); assert(size([], { damage: 1e6 }) <= 320);
  },
  'a shot bounces off shields twice, then the third destroys it'() {
    for (const cards of [[], ['powder-keg'], full('untouchable')]) {
      const { g, a, b } = duel(cards, cards); b.x = 640;
      const s = g.spawnBullet(a, 0, { gravity: 0 }); let n = 0;
      while (!s.dead && n++ < 600) { a.shieldT = b.shieldT = 0.3; g.tick(); }
      const count = (k) => g.fx.filter((e) => e.k === k).length;
      assert(s.dead && n < 300, 'destroyed'); assert.equal(count('reflect'), 2); assert.equal(count('boom'), 0, 'quietly');
      assert.equal(a.hp, a.stats.maxHp); assert.equal(b.hp, b.stats.maxHp);
    }
  },
  'lobby settings: rounds to win and upgrades per loss, per room'() {
    const g = new Game(reg, { random }), a = g.addPlayer('A'), b = g.addPlayer('B'), c = g.addPlayer('C', true);
    g.configure({ toWin: 2, picks: 3 }); assert.deepEqual([g.rules.roundsToWin, g.rules.picksPerRound], [2, 3]);
    g.configure({ toWin: 'x', picks: 2.5 }); g.configure({}); assert.deepEqual([g.rules.roundsToWin, g.rules.picksPerRound], [2, 3]);
    g.configure({ toWin: 999, picks: -4 }); assert.deepEqual([g.rules.roundsToWin, g.rules.picksPerRound], [15, 1]);
    assert.equal(new Game(reg).rules.roundsToWin, 5, 'other rooms unaffected');
    g.configure({ toWin: 2, picks: 3 }); g.start(); assert.equal(g.configure({ toWin: 9 }), false, 'locked once playing');
    const lose = () => { run(g, 600, () => { if (g.phase === 'fight') { g.damage(b, 1e6, null, { pierceShield: true }); b.livesLeft = c.livesLeft = 0; g.damage(b, 1e6, null, { pierceShield: true }); g.damage(c, 1e6, null, { pierceShield: true }); g.damage(c, 1e6, null, { pierceShield: true }); } }); };
    lose(); const until = (ok) => { for (let i = 0; !ok(); i++) { assert(i < 6000, 'stuck'); g.tick(); } }; until(() => b.offers); assert.equal(g.phase, 'pick'); assert.equal(a.offers, null);
    g.pick(b, 0); assert.equal(b.offers, null); until(() => b.offers); assert.equal(g.turn.n, 2); g.pick(b, 0); until(() => g.phase !== 'pick'); assert.equal(c.cards.filter((x) => reg.cards.get(x).kind !== 'mythic').length, 3, 'bot took all three');
    assert.equal(b.cards.filter((x) => reg.cards.get(x).kind !== 'mythic').length, 3, 'timeout fills the rest');
    const e = new Game(reg, { random }); e.addPlayer('A'); const l = e.addPlayer('B'); e.configure({ toWin: 1 }); e.start(); run(e, 125); e.damage(l, 999); run(e, 115); assert.equal(e.phase, 'matchEnd'); run(e, 3600); assert.equal(e.phase, 'matchEnd', 'waits for the host'); e.toLobby(); assert.equal(e.phase, 'lobby'); assert.equal(e.state().report, null);
  },
  'card marks: piece, ready combo, ready mythic'() {
    const cat = Object.fromEntries(reg.cards), at = (id, owned) => markFor(id, owned, cat);
    assert.equal(at('slow-mend', ['leech']), null);
    assert.deepEqual(at('rubber-rounds', []), { mythic: false, ready: false, partners: [] });
    assert.deepEqual(at('rubber-rounds', ['powder-keg']), { mythic: false, ready: true, partners: ['powder-keg'] });
    assert.deepEqual(at('venom', ['leech', 'cold-snap']).partners.sort(), ['cold-snap', 'leech']);
    assert.equal(at('rubber-rounds', ['rubber-rounds', 'powder-keg']), null, 'a second copy unlocks nothing');
    assert.deepEqual(at('trick-shot', ['rubber-rounds', 'flat-shot']), { mythic: true, ready: false, partners: [] });
    const own = ['powder-keg', 'rubber-rounds', 'flat-shot', 'chain-reaction'];
    assert.deepEqual(at('trick-shot', own), { mythic: true, ready: true, partners: ['chain-reaction'] });
    assert.deepEqual(markFor('x', ['x'], { x: { requires: [] }, y: { requires: ['x', 'x'], kind: 'combo' } }), { mythic: false, ready: true, partners: ['x'] });
    // The mark must agree with what the server really does.
    for (const m of [...reg.cards.values()].filter((c) => c.kind === 'mythic')) {
      const list = parts(m.id), lastCard = list.at(-1), { g, a } = duel(); a.cards = list.slice(0, -1);
      assert(at(lastCard, a.cards).ready && at(lastCard, a.cards).mythic, m.id);
      g.phase = 'pick'; a.offers = [lastCard]; g.pick(a, 0); assert(a.cards.includes(m.id));
    }
  },
  'faces are varied and drawable; intro runs once and can be skipped'() {
    assert.deepEqual([EYES, MOUTHS, INTROS], [STYLES.eyes, STYLES.mouths, INTRO_STYLES]); assert.equal(new Set(CAST.map((c) => c[0])).size, CAST.length);
    const g = new Game(reg, { random }); g.rules.introSeconds = 2; for (let i = 0; i < 6; i++) g.addPlayer(`P${i}`, i > 1);
    assert.equal(new Set(g.players.map((p) => p.face.eyes)).size, 6); assert.equal(new Set(g.players.map((p) => p.face.mouth)).size, 6);
    assert.equal(HATS, DRAWN_HATS.length); assert.equal(new Set(g.players.map((p) => p.face.hat)).size, 6, 'a different hat each');
    const pen = new Proxy({}, { get: (o, k) => o[k] ?? ((...a) => { for (const v of a) if (typeof v === 'number') assert(Number.isFinite(v)); }), set: (o, k, v) => { o[k] = v; return true; } }); for (let hat = 0; hat < HATS; hat++) for (const layer of ['back', 'front']) for (const aim of [0, 3]) drawHat(pen, 20, aim, { hat }, layer);
    g.start(); assert.equal(g.phase, 'intro'); for (const k of ['nick', 'style']) assert.equal(new Set(g.state().intro.cards.map((c) => c[k])).size, 6);
    const y = g.players[2].y; run(g, 700); assert.equal(g.phase, 'intro'); assert.equal(g.players[2].y, y, 'nobody moves'); run(g, 25); assert.equal(g.phase, 'countdown');
    g.startRound(); assert.equal(g.phase, 'countdown', 'only before round 1');
    g.toLobby(); g.start(); const [a, b] = g.players; g.skip(a); g.skip(a); assert.equal(g.phase, 'intro'); g.skip(b); assert.equal(g.phase, 'countdown'); assert.equal(g.state().intro, null);
  },
  'breakable walls: block, crack, then open for good, and prediction agrees'() {
    const { g, a, b } = duel(); rig(g, { walls: [{ x: 600, y: 640, w: 30, h: 160, hp: 100 }] });
    const wall = () => g.solids.at(-1), hit = () => { g.spawnBullet(a, 0, { gravity: 0 }); run(g, 20); };
    hit(); hit(); assert.equal(g.walls[0], 44); assert.equal(b.hp, 100); assert(!wall().gone);
    a.x = 560; const mine = copyBody(a); let seq = 0;
    run(g, 60, (i) => { if (i === 20) g.hurtWall(0, 99); g.queueInput(a, ++seq, BTN.RIGHT, 0); stepPlayer(mine, BTN.RIGHT, a.stats, solidsAt(g.map, g.roundTick + 1, g.broke, i === 20 ? [g.roundTick] : g.smashed, g.pressed)); if (i === 19) assert(Math.abs(a.x - 578) < 1, `held at ${a.x}`); });
    assert(wall().gone && a.x > 640); assert.deepEqual(copyBody(a), mine);
    rig(g, { walls: [{ x: 600, y: 640, w: 30, h: 160, hp: 40 }] }); g.blast(540, 700, 100, 50, null); assert.equal(g.walls[0], 0, 'blasts break walls');
    rig(g, { walls: [{ x: 600, y: 640, w: 30, h: 160 }] }); assert.equal(g.walls[0], 96, 'back next round');
  },
  'barrels: shot, chain reaction, shield, falling, pit'() {
    let d = duel(); rig(d.g, { barrels: [{ x: 700, y: 780 }, { x: 830, y: 780 }] }); d.b.x = 930; run(d.g, 5); assert.equal(d.g.barrels.length, 2); assert.equal(Math.round(d.g.barrels[0].y), 780);
    d.g.spawnBullet(d.a, 0, { gravity: 0 }); run(d.g, 20); assert.equal(d.g.barrels.length, 1, 'one at a time'); run(d.g, 12); assert.equal(d.g.barrels.length, 0); assert(d.b.hp < 80 && d.b.hp > 40, `hp ${d.b.hp}`); assert.equal(d.a.hp, 100);
    d = duel(); rig(d.g, { barrels: [{ x: 460, y: 780 }] }); d.g.spawnBullet(d.a, 0, { gravity: 0 }); run(d.g, 10); assert(d.a.hp < 100, 'hurts whoever set it off');
    d = duel(); rig(d.g, { barrels: [{ x: 460, y: 780 }] }); const away = d.g.spawnBullet(d.a, Math.PI, { gravity: 0 }); run(d.g, 5); assert(!away.dead && d.g.barrels.length === 1);
    d = duel(); rig(d.g, { barrels: [{ x: 460, y: 780 }] }); d.g.raiseShield(d.a); d.g.hurtBarrel(d.g.barrels[0], 99, d.b.id); assert.equal(d.a.hp, 100, 'shield holds');
    d = duel(); rig(d.g, {}); d.g.addBarrel(800, 650); run(d.g, 60); assert.equal(d.g.barrels.length, 1, 'short drop is safe'); d.g.addBarrel(500, -60); run(d.g, 90); assert.equal(d.g.barrels.filter((o) => o.x === 500).length, 0, 'long drop is not');
    d = duel(); rig(d.g, { hanging: [{ x: 700, y: 500, w: 200, h: 24 }], barrels: [{ x: 800, y: 480 }] }); run(d.g, 5); d.g.hurtChains(999, 714, 300, 8); run(d.g, 40); assert(!d.g.barrels.length || Math.abs(d.g.barrels[0].x - 800) > 3, 'slides off a tilting platform');
    d = duel(); d.g.setMap(normalizeMap({ ...flat, solids: [[0, 800, 600, 100]], barrels: [{ x: 900, y: 700 }] })); run(d.g, 90); assert.equal(d.g.barrels.length, 0, 'lost to the pit');
  },
  'buttons: move, drop, barrels, cannon'() {
    const press = (g, p, x) => { p.x = x; p.y = 778; p.on = 0; run(g, 2); };
    let d = duel(); rig(d.g, { movers: [{ x: 700, y: 700, w: 100, h: 24, to: [700, 400], mode: 'triggered' }], buttons: [{ x: 500, y: 800, does: 'move', target: 0 }] });
    run(d.g, 200); assert.equal(d.g.solids[1].y, 700, 'waits'); press(d.g, d.a, 520); const at = d.g.pressed[0]; assert(at > 0); assert.equal(d.g.solids[1].y, 700, 'warning first'); run(d.g, 70); assert.equal(d.g.solids[1].y, 400);
    assert.equal(d.g.pressed[0], at, 'not again while busy'); d.a.x = 100; run(d.g, 200); assert.equal(d.g.solids[1].y, 700, 'comes home'); run(d.g, 300); press(d.g, d.a, 520); assert(d.g.pressed[0] > at, 'works again');
    d = duel(); rig(d.g, { hanging: [{ x: 700, y: 400, w: 200, h: 24 }], buttons: [{ x: 500, y: 800, does: 'drop', target: 0 }] }); press(d.g, d.a, 520); assert.deepEqual(d.g.chains[0], [0, 0]); run(d.g, 200); assert(d.g.solids[1].cy > 700);
    d = duel(); rig(d.g, { buttons: [{ x: 500, y: 800, does: 'barrels', at: [1000] }] }); press(d.g, d.a, 520); run(d.g, 100); assert(d.b.hp < 100, 'lands on their head'); assert.equal(d.a.hp, 100);
    d = duel(full('the-hive')); rig(d.g, { buttons: [{ x: 500, y: 800, does: 'cannon', from: [60, 778], to: [1500, 778] }] }); press(d.g, d.a, 520); run(d.g, 130); assert(d.b.hp < 100 && d.b.hp >= 0); assert.equal(d.a.hp, d.a.stats.maxHp, 'never hits the presser'); assert(!d.g.badMods);
    for (const bad of [{ does: 'move', target: 0 }, { does: 'drop', target: 3 }, { does: 'barrels' }, { does: 'cannon', from: [1, 2] }, { does: 'dance' }]) assert.throws(() => normalizeMap({ ...flat, solids: [[0, 800, 1600, 100]], buttons: [{ x: 1, y: 800, ...bad }] }), /button 0/);
  },
  'map items rest on solid ground and out of the way'() {
    for (const m of reg.maps.values()) {
      const s = solidsAt(m, 0), wallsFrom = s.length - m.walls.length;
      for (const b of m.barrels) { assert(!s.some((o) => boxHits(b.x, b.y, 20, o)), `${m.id} barrel ${b.x} in a wall`); assert(s.some((o) => Math.abs(b.y + 20 - o.y) < 1 && b.x > o.x && b.x < o.x + o.w), `${m.id} barrel ${b.x} floats`);
        for (const [x, y] of m.spawns) assert(Math.hypot(x - b.x, y - b.y) > 44, `${m.id} barrel ${b.x} on a spawn`); }
      for (const b of m.buttons) { assert(s.some((o) => o.y === b.y && b.x >= o.x && b.x + b.w <= o.x + o.w), `${m.id} button ${b.x} floats`); assert(!s.some((o) => boxHits(b.x + b.w / 2, b.y - 22, 22, o)), `${m.id} button ${b.x} blocked`);
        assert(!m.barrels.some((o) => boxHits(o.x, o.y, 20, { x: b.x, y: b.y - 12, w: b.w, h: 12 })), `${m.id} button ${b.x} under a barrel`);
        for (const [x, y] of m.spawns) assert(!boxHits(x, b.y - 22 < y ? y : b.y - 22, 22, { x: b.x, y: b.y - 12, w: b.w, h: 12 }) || Math.abs(y - b.y) > 90, `${m.id} button ${b.x} under a spawn`); }
      m.walls.forEach((w, i) => { assert(!s.some((o, j) => j !== wallsFrom + i && o.x < w.x + w.w && o.x + o.w > w.x && o.y < w.y + w.h && o.y + o.h > w.y), `${m.id} wall ${w.x} overlaps`); assert(s.some((o) => o.y === w.y + w.h && o.x <= w.x && o.x + o.w >= w.x + w.w), `${m.id} wall ${w.x} floats`); });
    }
    for (const m of ['courtyard', 'steps', 'tower', 'windworks', 'vault']) assert(reg.maps.get(m).buttons.length, m);
  },
  'impact cards: rockets, harpoon, helium and barrels'() {
    const hit = (cards, x = 700) => { const d = duel(cards); d.b.x = x; d.g.spawnBullet(d.a, 0, { gravity: 0 }); while (d.b.hp === d.b.stats.maxHp) d.g.tick(); return d; };
    let d = hit([]); run(d.g, 45); const plain = d.b.x;
    d = hit(['booster-shot']); assert(d.g.zones.some((z) => z.type === 'thruster')); run(d.g, 45); assert(d.b.x > plain + 250, `${plain} -> ${d.b.x}`); run(d.g, 30); assert.equal(d.b.pushT, 0); assert(!d.g.zones.length);
    d = hit(['harpoon']); run(d.g, 30); assert(d.b.x < 600, `dragged to ${d.b.x}`);
    d = hit(['booster-shot', 'harpoon']); run(d.g, 40); const far = d.b.x; run(d.g, 40); assert(far > 900 && d.b.x < far - 200, `${far} then ${d.b.x}`);
    d = hit(['helium-rounds']); run(d.g, 70); assert(d.b.y < 640, `floats to ${d.b.y}`); run(d.g, 120); assert(d.b.y > 770, 'and lands');
    d = hit(full('splat'), 1300); run(d.g, 60); assert(d.b.hp < 100 - d.a.stats.damage - 25, `splat ${d.b.hp}`);
    d = duel(['booster-shot']); rig(d.g, { barrels: [{ x: 600, y: 780 }] }); d.g.spawnBullet(d.a, 0, { gravity: 0 }); run(d.g, 45); assert.equal(d.g.barrels.length, 0); assert(d.b.hp < 100, 'barrel flew into them'); assert.equal(d.a.hp, 100);
    // Being pushed, floating and sliding are all predicted exactly by the client.
    d = duel(); Object.assign(d.b, { pushT: 0.5, pushX: 500, pushY: -300, floatT: 1, iceT: 2 }); const mine = copyBody(d.b); let seq = 0;
    run(d.g, 150, (i) => { const bits = i % 50 < 25 ? BTN.LEFT : BTN.RIGHT; d.g.queueInput(d.b, ++seq, bits, 0); stepPlayer(mine, bits, d.b.stats, d.g.map.solids); }); assert.deepEqual(copyBody(d.b), mine);
  },
  'impact cards: ice, tar, fire, springs, bombs, demolition'() {
    const lay = (cards, at = 1000) => { const d = duel(cards); const s = d.g.spawnBullet(d.a, Math.PI / 2, { x: at, y: 700, gravity: 0 }); d.b.x = 1300; run(d.g, 8); assert(s.dead); d.b.x = at; d.b.y = 778; run(d.g, 5); return d; };   // idle players settle on tick 12
    const stop = (d, p) => { p.vx = 400; const x = p.x; run(d.g, 40); return Math.abs(p.x - x); };
    let d = lay(['black-ice']); assert.equal(d.g.zones[0].type, 'ice'); const slid = stop(d, d.b); assert(slid > 90, `slid ${slid}`); d = duel(); assert(stop(d, d.b) < 40); d = lay(['black-ice']); d.a.x = 1000; run(d.g, 2); assert(stop(d, d.a) < 40, 'owner keeps their footing');
    d = lay(['tar-rounds']); assert(d.b.slowT > 0 && d.b.slowAmt === 0.55); run(d.g, 400); assert.equal(d.g.zones.length, 0, 'wears off');
    d = lay(['scorched-earth']); run(d.g, 60); assert(d.b.hp < 88 && d.b.hp > 78, `burnt to ${d.b.hp}`); assert.equal(d.a.hp, 100);
    d = lay(full('inferno')); run(d.g, 60); assert(d.b.hp < 72, `inferno ${d.b.hp}`); assert.equal(d.g.zones.length, 1);
    d = lay(full('ice-rink')); let froze = false; run(d.g, 80, () => { froze ||= d.b.frozenT > 0; }); assert(froze, 'rink freezes');
    d = lay(['spring-rounds']); assert(d.b.vy < -900, `sprung ${d.b.vy}`); d = lay(['spring-rounds']); d.a.x = 1000; d.a.y = 778; run(d.g, 2); assert(d.a.vy < -900, 'owner too');
    d = duel(['sticky-bombs']); d.g.spawnBullet(d.a, 0, { gravity: 0 }); run(d.g, 40); const hp = d.b.hp; assert(hp < 100 && d.g.zones[0].type === 'sticky'); d.b.x += 200; run(d.g, 60); assert(d.b.hp < hp - 10, 'follows its victim');
    d = duel(['demolition']); rig(d.g, { walls: [{ x: 600, y: 640, w: 30, h: 160 }] }); d.g.spawnBullet(d.a, 0, { gravity: 0 }); run(d.g, 20); assert.equal(d.g.walls[0], 0, 'one shot'); 
    // Patches: only on top of things, renewed not stacked, capped, and carried by moving ground.
    d = duel(['black-ice']); rig(d.g, { solids: [[0, 800, 1600, 100], [600, 600, 40, 200]], movers: [{ x: 700, y: 500, w: 200, h: 24, to: [1000, 500], seconds: 4 }] }); const drop = (x, y = 300) => d.g.spawnBullet(d.a, Math.PI / 2, { x, y, gravity: 0 });
    d.g.spawnBullet(d.a, 0, { gravity: 0 }); run(d.g, 20); assert.equal(d.g.zones.length, 0, 'not on the side of a wall'); drop(300); run(d.g, 40); drop(320); run(d.g, 40); assert.equal(d.g.zones.length, 1);
    d = duel(['black-ice']); rig(d.g, { movers: [{ x: 700, y: 500, w: 300, h: 24, to: [1000, 500], seconds: 4 }] }); d.g.spawnBullet(d.a, Math.PI / 2, { x: 850, y: 400, gravity: 0 }); run(d.g, 10); const z = d.g.zones[0], off = z.x - d.g.solids[1].x; run(d.g, 60); assert(Math.abs(z.x - d.g.solids[1].x - off) < 0.5 && z.on === 1);
    d = duel(['black-ice']); for (let i = 0; i < 9; i++) d.g.spawnBullet(d.a, Math.PI / 2, { x: 100 + i * 160, y: 700, gravity: 0 }); run(d.g, 10); assert.equal(d.g.zones.length, 6);
  },
  'every upgrade survives a bot match without errors'() {
    const ids = [...reg.cards.values()].filter((c) => c.kind !== 'mythic').map((c) => c.id); const maps = [...reg.maps.values()];
    for (let i = 0; i < ids.length; i += 4) {
      const g = new Game(reg, { random }); for (let k = 0; k < 4; k++) g.addPlayer(`B${k}`, true); g.start();
      g.players.forEach((p, k) => { p.cards = [...new Set([...full(ids[(i + k) % ids.length]), 'rubber-rounds'])]; g.rebuildStats(p); }); g.startRound(); g.setMap(maps[(i / 4) % maps.length]);
      g.players.forEach((p, k) => Object.assign(p, newBody(...g.map.spawns[k]), { hp: 400 })); g.phase = 'fight'; g.phaseT = 0; run(g, 500, () => { g.fx = []; });
      assert(!g.badMods, [...g.badMods ?? []].join()); for (const p of g.players) assert(Number.isFinite(p.x + p.y + p.hp));
    }
  },
  'wrecking balls: chain, momentum, smashing, rest and pit'() {
    const yard = (extra = {}, ball = {}) => { const d = duel(); rig(d.g, { hazards: [{ type: 'ball', x: 800, y: 0, length: 500, seconds: 4, ...ball }], ...extra }); d.a.x = 100; d.b.x = 1500; return d; };
    let d = yard(); const chainAt = () => { const p = d.g.hazardPos(d.g.map.hazards[0]); return { x: (800 + p.x) / 2, y: p.y / 2 }; };
    for (let i = 0; i < 2; i++) { const c = chainAt(); d.g.spawnBullet(d.a, 0, { x: c.x - 12, y: c.y, gravity: 0 }); run(d.g, 4); } assert.equal(d.g.balls[0].hp, 24); assert(!d.g.balls[0].loose, 'still swinging');
    run(d.g, 60 - d.g.roundTick); d.g.hurtChains(99, chainAt().x, chainAt().y, 20); const b = d.g.balls[0].loose; assert(b && Math.abs(b.vx) > 300, `keeps its speed: ${b.vx}`); assert(d.g.fx.some((e) => e.k === 'snap'));
    const from = b.x; run(d.g, 60); assert(Math.abs(b.x - from) > 200); run(d.g, 600, () => assert(b.y < 761 && b.x > 30 && b.x < 1570, `stays in: ${b.x},${b.y}`)); assert.equal(d.g.snapshot().wr[0].length, 3);
    d = yard(); d.g.releaseBall(0); const l = d.g.balls[0].loose; Object.assign(l, { x: 800, y: 760, vx: 500, vy: 0 }); d.b.x = 950; run(d.g, 30); assert.equal(d.b.hp, 65, 'hit once'); assert(d.b.x > 960);
    Object.assign(l, { x: d.b.x, y: 760, vx: 0, vy: 0 }); const hp = d.b.hp; run(d.g, 60); assert.equal(d.b.hp, hp, 'harmless at rest');
    d = yard({ walls: [{ x: 900, y: 640, w: 30, h: 160 }], barrels: [{ x: 1050, y: 780 }] }); d.g.releaseBall(0); Object.assign(d.g.balls[0].loose, { x: 800, y: 760, vx: 700, vy: 0 }); run(d.g, 15); assert.equal(d.g.walls[0], 0); assert(d.g.balls[0].loose.vx > 400, 'goes through'); run(d.g, 40); assert.equal(d.g.barrels.length, 0);
    d = yard({ solids: [[0, 800, 500, 100]] }); d.g.releaseBall(0); run(d.g, 120); assert(d.g.balls[0].gone); assert.deepEqual(d.g.snapshot().wr, [[0]]); run(d.g, 10);
    d = yard({ buttons: [{ x: 300, y: 800, does: 'release', target: 0 }] }); d.a.x = 325; run(d.g, 20); assert(d.g.balls[0].loose); d.g.setMap(d.g.map); assert(!d.g.balls[0].loose, 'back next round');
    assert.throws(() => normalizeMap({ ...flat, solids: [[0, 800, 1600, 100]], buttons: [{ x: 1, y: 800, does: 'release', target: 0 }] }), /button 0/);
    d = yard({ hazards: [{ type: 'ball', x: 600, y: 0 }, { type: 'ball', x: 1000, y: 0, r: 55 }] }); d.g.releaseBall(0); d.g.releaseBall(1); const [p1, p2] = d.g.balls.map((q) => q.loose);
    Object.assign(p1, { x: 600, y: 760, vx: 600, vy: 0 }); Object.assign(p2, { x: 800, y: 745, vx: 0, vy: 0 }); run(d.g, 60, () => assert(Math.hypot(p1.x - p2.x, p1.y - p2.y) > 80, 'balls sink into each other')); assert(p2.vx > 150 && p1.vx < p2.vx, `passes it on: ${p1.vx} ${p2.vx}`);
    const m = reg.maps.get('swingshift'); for (let t = 0; t < 216; t++) for (const h of m.hazards) { const p = hazardAt(h, t); assert(!solidsAt(m, t).some((s) => Math.hypot(p.x - Math.min(s.x + s.w, Math.max(s.x, p.x)), p.y - Math.min(s.y + s.h, Math.max(s.y, p.y))) < h.r), `clips at ${p.x},${p.y}`);
      for (const o of m.hazards) { const q = hazardAt(o, t); assert(o === h || Math.hypot(p.x - q.x, p.y - q.y) > h.r + o.r, 'balls overlap'); } }
  },
  'match tally counts the right things'() {
    let d = duel(); const shoot = (p, aim) => { p.aim = aim; d.g.shoot(p); p.vx = p.vy = 0; };
    d.b.x = 640; shoot(d.a, -0.1); run(d.g, 30); shoot(d.a, Math.PI); run(d.g, 60); assert.deepEqual([d.a.tally.fired, d.a.tally.hits, d.a.tally.dealt], [2, 1, 28]);
    d = duel(); d.b.x = 640; d.g.raiseShield(d.b); d.b.shieldIdle = true; d.b.shieldT = 0.5; d.b.tally.shields = 1; shoot(d.a, -0.1); run(d.g, 60); assert.equal(d.a.tally.returned, 1); assert.equal(d.b.tally.useful, 1); assert.equal(d.b.tally.hits, 0, 'a reflected shot is not aim'); assert.equal(d.a.tally.hits, 0);
    d = duel(); d.g.damage(d.a, 40, d.a); d.g.damage(d.a, 999, d.a); assert.deepEqual([d.a.tally.selfDamage, d.a.tally.suicides, d.a.tally.deaths, d.a.tally.firstOut], [100, 1, 1, 1]); assert.equal(d.b.tally.firstOut, 0);
    d = duel(); d.g.setMap(normalizeMap({ ...flat, solids: [[900, 800, 400, 100]] })); d.a.y = 880; run(d.g, 60); assert.equal(d.a.tally.pits, 1);
    d = duel(); let q = 0; run(d.g, 60, (i) => d.g.queueInput(d.a, ++q, i < 30 ? BTN.LEFT : 0, 0)); assert.equal(d.a.tally.alive, 60); assert.equal(d.a.tally.idle, 30);
    d = duel(); q = 0; run(d.g, 30, (i) => d.g.queueInput(d.a, ++q, BTN.SHIELD, 0)); assert.deepEqual([d.a.tally.shields, d.a.tally.useful], [1, 0]);
  },
  'roasts: everyone gets a different one, and every line reads properly'() {
    const cast = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, wins: i === 2 ? 5 : 0, tally: { ...newTally(), rounds: 9, shields: 1, useful: 1 } }));
    let r = buildReport(cast, 3, 9, random); assert.equal(r.length, 6); assert.equal(r[0].id, 3); assert.equal(new Set(r.map((x) => x.title)).size, 6); assert(r.every((x) => x.title && x.line));
    cast[0].tally = { ...cast[0].tally, pits: 30 }; cast[1].tally = { ...cast[1].tally, fired: 80, hits: 2, dealt: 70 }; r = buildReport(cast, 3, 9, random);
    assert.equal(r.find((x) => x.id === 1).title, 'Pit Regular'); assert.equal(r.find((x) => x.id === 2).title, 'Danger to Scenery'); assert.equal(r.find((x) => x.id === 2).stats.accuracy, 3); assert.equal(r[0].stats.quickest, null);
    for (const n of [1, 3]) { const t = { ...newTally(), rounds: n, deaths: n, fired: 20 * n, hits: n, selfHits: n, returned: n, suicides: n, pits: n, roof: n, hazards: n, crushed: n, shields: 6, useful: 0, firstOut: n, quickest: 2, alive: 900, idle: 400, dealt: 5, selfDamage: 70 };
      for (const o of ROASTS) { assert(Number.isFinite(o.score(t, { rounds: n, players: 3, won: true, averageDealt: 100 })), o.title); for (const l of o.lines) { const text = l(t, { rounds: n, players: 3 }); assert(!/undefined|NaN|Infinity|null/.test(text) && !/\b1 \w+s\b/.test(text.replace('1 pass', '')), text); } } }
    const g = new Game(reg, { random }); for (let i = 0; i < 4; i++) g.addPlayer(`B${i}`, true); g.configure({ toWin: 2 }); g.start(); let n = 0; while (g.phase !== 'matchEnd') { g.tick(); g.fx = []; assert(++n < 1e5); }
    const s = g.state().report; assert.equal(s.length, 4); assert.equal(s[0].id, g.lastWinner); JSON.stringify(s); for (const x of s) { assert(x.stats.accuracy === null || (x.stats.accuracy >= 0 && x.stats.accuracy <= 100)); console.log(`     ${x.title}: ${x.line}`); }
    g.removePlayer(s[1].id); g.removePlayer(s[2].id); g.removePlayer(s[3].id); assert.equal(g.phase, 'matchEnd', 'results stay when others leave');
  },
  'wind: bends shots, blows sideways, gusts, and buttons turn it round'() {
    const wind = (fan, more = {}) => { const d = duel(); rig(d.g, { hazards: [{ type: 'fan', x: 500, y: 0, w: 600, h: 800, ...fan }], ...more }); return d; };
    const path = (fan) => { const d = wind(fan), s = d.g.spawnBullet(d.a, 0, { x: 480, y: 400, gravity: 0 }); run(d.g, 24); return s; };
    const calm = path({ blow: [0, 0] }), up = path({ blow: [0, -500] }), tail = path({ blow: [400, 0] }), head = path({ blow: [-400, 0] });
    assert(Math.abs(calm.y - 400) < 1e-6 && up.y < 330, `lifted to ${up.y}`); assert(tail.x === calm.x && head.x < calm.x - 60, `${head.x} ${calm.x} ${tail.x}`);
    let d = wind({ blow: [-300, 0] }); run(d.g, 60); assert(d.b.x < 850 && d.b.hp === 100, `blown to ${d.b.x}`); assert.equal(d.a.x, 400, 'only inside it');
    const m = normalizeMap({ ...flat, solids: [[0, 800, 1600, 100]], hazards: [{ type: 'fan', x: 0, y: 0, w: 100, h: 100, blow: [300, 0], pulse: 6 }] }); const g0 = Array.from({ length: 360 }, (_, t) => fansAt(m, t)[0].blow[0]); assert(Math.max(...g0) === 300 && Math.min(...g0) === 0);
    // Turning it round, with the client's prediction agreeing throughout.
    for (const lasts of [undefined, 2]) {
      d = wind({ blow: [250, 0], lasts }, { buttons: [{ x: 300, y: 800, does: 'wind', target: 0 }] }); d.b.x = 700; const mine = copyBody(d.b); let seq = 0; const at = [];
      run(d.g, 320, (t) => { if (t === 20) { d.a.x = 325; } if (t === 40) d.a.x = 100; const bits = t % 40 < 8 ? BTN.JUMP : 0; const seen = d.g.turns; d.g.queueInput(d.b, ++seq, bits, 0); stepPlayer(mine, bits, d.b.stats, solidsAt(d.g.map, d.g.roundTick + 1), fansAt(d.g.map, d.g.roundTick + 1, seen)); at.push(d.g.fans[0].blow[0]); });
      assert.deepEqual(copyBody(d.b), mine); assert(at.includes(-250) && at[10] === 250, 'reversed'); assert.equal(at.at(-1), lasts ? 250 : -250);
    }
    d.a.x = 325; run(d.g, 80); assert(d.g.fans[0].blow[0] < 0, 'and again');
    assert.throws(() => normalizeMap({ ...flat, solids: [[0, 800, 1600, 100]], buttons: [{ x: 1, y: 800, does: 'wind', target: 0 }] }), /button 0/);
    assert([...reg.maps.values()].filter((o) => o.hazards.some((h) => h.type === 'fan' && h.blow[0])).length >= 3);
  },
  'roof: hurts, throws you down, and a shield blocks the damage'() {
    const jump = (set, shield) => { const d = duel(); Object.assign(d.a, { y: 200, vy: -900, ...set }); let seq = 0, low = 999, down = 0; const mine = copyBody(d.a);
      run(d.g, 25, () => { if (shield) d.a.shieldT = 0.2; d.g.queueInput(d.a, ++seq, 0, 0); stepPlayer(mine, 0, d.a.stats, d.g.map.solids); low = Math.min(low, d.a.y); down = Math.max(down, d.a.vy); }); assert.deepEqual(copyBody(d.a), mine, 'predicted'); return { ...d, low, down }; };
    let d = jump({}); assert.equal(d.low, d.a.stats.size); assert.equal(d.a.hp, 80); assert.equal(d.a.tally.roof, 1); assert(d.down >= 750 && d.g.fx.some((e) => e.k === 'roof'));
    d = jump({}, true); assert.equal(d.a.hp, 100, 'shielded'); assert(d.down >= 750, 'still pushed');
    d = jump({ y: 500, vy: 0, pushT: 1.5, pushX: 0, pushY: -900, floatT: 2 }); run(d.g, 60); assert.equal(d.a.tally.roof, 1, 'a rocket cannot pin you there'); assert(d.a.y > 300);
    d = duel(); Object.assign(d.a, { y: 90 }); d.g.teleport(d.a, -Math.PI / 2, 300); assert(d.a.y >= d.a.stats.size, 'blink stops short of it');
    d = duel(); const s = d.g.spawnBullet(d.a, -Math.PI / 2); run(d.g, 60); assert(!s.dead && s.y < 300, 'shots may leave the screen');
  },
  'basic shots: four to beat a player, and scenery takes as many as before'() {
    const s = reg.baseStats.damage, shots = (hp) => Math.ceil(hp / s); assert.equal(s, 28); assert.equal(shots(100), 4);
    const d = duel(); d.g.addBarrel(700, 780); d.g.hurtBarrel(d.g.barrels[0], s, null); assert(d.g.barrels[0].dead, 'one shot sets off a barrel');
    const m = normalizeMap({ ...flat, solids: [[0, 800, 1600, 100]], walls: [{ x: 600, y: 700, w: 30, h: 100 }], hazards: [{ type: 'ball', x: 800, y: 0 }], hanging: [{ x: 600, y: 300, w: 200, h: 24 }] });
    assert.deepEqual([m.walls[0].hp, m.hazards[0].chainHp, m.hanging[0].chainHp].map(shots), [4, 3, 3]);
  },
  'picking: order, rerolls, and leaving on your turn'() {
    const start = (n) => { const g = new Game(reg, { random }), ps = Array.from({ length: n }, (_, i) => g.addPlayer(`P${i}`)); g.start(); run(g, 130); return { g, ps }; };
    let { g, ps } = start(4); ps[1].wins = 2; run(g, 1); for (const i of [3, 1, 2]) { g.damage(ps[i], 999); run(g, 5); } run(g, 100); assert.deepEqual([g.turn.id, ...g.pickQueue], [ps[3], ps[2], ps[1]].map((p) => p.id), 'fewest wins, then first to fall');
    const p = ps[3], old = [...p.offers]; assert(!g.reroll(ps[2])); g.phaseT = 5; assert(g.reroll(p)); assert.equal(p.offers.length, 3); assert(!p.offers.some((c) => old.includes(c)), 'all new'); assert.deepEqual(g.turn.offers, p.offers); assert(g.phaseT <= 5, 'the clock keeps running'); assert(!g.reroll(p), 'once per match');
    g.removePlayer(p.id); assert.equal(g.turn.id, ps[2].id, 'skips a player who left'); g.removePlayer(ps[1].id); g.pick(ps[2], 0); assert(!g.reroll(ps[2])); run(g, 75); assert.equal(g.phase, 'countdown'); assert.equal(ps[2].rerolls, 1);
    g.toLobby(); g.start(); assert(g.players.every((o) => o.rerolls === 1)); assert.equal(g.state().turn, null);
    ({ g, ps } = start(2)); g.damage(ps[1], 999); run(g, 100); g.removePlayer(ps[1].id); assert.equal(g.phase, 'lobby');
  },
  'kill cam: who did it, skipping, and a watchable recording'() {
    for (const s of [0, 0.5, 1.4, 2.6]) assert(warp(s + 0.1).at > warp(s).at); assert(Math.abs(warp(9).at - 0.4) < 1e-9); assert(warp(1.5).speed < 0.3);
    const go = (kill) => { const d = duel(); d.g.rules.killCamSeconds = 3; d.b.x = 700; wipe(); kill(d); const snap = () => { if (d.g.tickNo % 2) return; const s = JSON.parse(JSON.stringify(d.g.snapshot())); d.g.fx = []; record({ ...s, t: s.k * TICK }); }; run(d.g, 60, snap); while (d.g.phase !== 'killcam') { snap(); d.g.tick(); } return d; };
    const d = go(({ g, a, b }) => { b.hp = 5; b.vx = 200; g.later(0.9, () => g.spawnBullet(a, 0, { gravity: 0 })); }); const st = JSON.parse(JSON.stringify(d.g.state()));
    assert.equal(st.replay.victim, d.b.id); assert.equal(st.replay.killer, d.a.id); const seen = []; let starts = 0, alive = 0, last = -1;
    for (let t = 0; t < 3; t += 1 / 60) { const r = replayScene(st.replay, st, t, () => starts++, (e) => seen.push(e.k)); assert(r, `no picture at ${t}`); assert(r.scene.time >= last); last = r.scene.time; assert.equal(r.scene.players.length, 2); alive += r.scene.players.every((p) => p.al); const c = r.scene.cam; assert(c.zoom >= 1 && c.x - 800 / c.zoom >= -56 && c.y + 450 / c.zoom <= 956); }
    assert.equal(starts, 1); assert(alive > 30 && alive < 175, `alive for ${alive} frames`); assert.equal(seen.filter((k) => k === 'die').length, 1); assert(seen.includes('hit'));
    d.g.skip(d.a); d.g.skip(d.a); assert.equal(d.g.phase, 'killcam'); d.g.skip(d.b); assert.equal(d.g.phase, 'pick'); assert.equal(d.g.state().replay, null);
    wipe(); assert.equal(replayScene(st.replay, st, 1, () => {}, () => {}), null, 'nothing recorded');
    assert.equal(go(({ g, b }) => g.later(0.5, () => g.damage(b, 999))).g.replay.killer, null); const own = go(({ g, b }) => g.later(0.5, () => g.damage(b, 999, b))); assert.equal(own.g.replay.killer, own.b.id); run(own.g, 182); assert.equal(own.g.phase, 'pick', 'ends by itself');
  },
  'play of the game: picks the best moment, records it, and shows it'() {
    const game = (n, wins = 1) => { const g = new Game(reg, { random }), ps = Array.from({ length: n }, (_, i) => g.addPlayer(`P${i}`)), reel = new Reel(); Object.assign(g.rules, { playOfTheGame: 1, killCamSeconds: 3, roundsToWin: wins }); g.start();
      const go = (k) => { for (let i = 0; i < k; i++) { g.tick(); if (g.tickNo % 2) continue; const j = JSON.stringify(g.snapshot()); g.fx = []; reel.add(g, j); } }; go(130); return { g, ps, reel, go }; };
    let { g, ps, reel, go } = game(4); go(120); g.damage(ps[1], 999, ps[0]); go(70); g.damage(ps[2], 999, ps[0]); assert.equal(g.best.label, 'Double kill'); go(300); g.damage(ps[3], 999, ps[0]); assert.equal(g.best.kills.length, 2, 'a lone kill does not beat a double');
    go(80); assert.equal(g.phase, 'killcam'); go(181); assert.equal(g.phase, 'potg'); const { potg } = JSON.parse(JSON.stringify(g.state())), clip = JSON.parse(reel.clip); assert.equal(potg.star, ps[0].id); assert.equal(clip.id, potg.id); assert(potg.seconds < 12, `${potg.seconds}s`);
    const show = playOfTheGame(potg, clip), seen = [], counts = new Set(); let slow = 0, last = -1; for (let t = 0; t < potg.seconds - POTG_TITLE; t += 1 / 60) { const r = show(t, (e) => seen.push(e)); counts.add(r.count); slow += r.speed < 0.3; assert(r.scene.time >= last); last = r.scene.time; const c = r.scene.cam; assert(Number.isFinite(c.x + c.y) && c.zoom >= 1 && c.zoom <= 2); }
    assert.equal(seen.filter((e) => e.k === 'die').length, 2, 'both kills are in the clip'); assert.deepEqual([...counts], [0, 1, 2]); assert(slow > 150, 'slow motion'); assert.equal(playOfTheGame({ ...potg, id: 0 }, clip), null); assert.equal(playOfTheGame(potg, null), null);
    for (const p of ps) g.skip(p); assert.equal(g.phase, 'matchEnd'); assert(g.state().report && !g.state().potg); g.toLobby(); g.start(); assert.equal(g.best, null);
    ({ g, ps, reel, go } = game(2)); go(100); g.damage(ps[1], 999, ps[0]); go(80); assert.equal(g.phase, 'potg', 'no kill cam of the same kill first'); assert.equal(JSON.parse(reel.clip).id, g.potg.id); go(Math.ceil(g.potg.seconds * 60)); assert.equal(g.phase, 'matchEnd');
    ({ g, ps, go } = game(3)); g.damage(ps[2], 999); assert.equal(g.best.label, 'Beaten by the level'); g.damage(ps[1], 999, ps[1]); assert.equal(g.best.label, 'Own goal'); g.removePlayer(ps[1].id);
    ({ g, ps, go } = game(2, 3)); const b = g.spawnBullet(ps[0], 0); Object.assign(b, { shieldBounces: 1 }); g.damage(ps[1], 999, ps[0], { bullet: b }); assert.equal(g.best.label, 'Returned to sender'); go(80); assert.equal(g.phase, 'killcam', 'match not over');
    const cuts = potgCuts([{ k: 0 }, { k: 5 }, { k: 200 }]); let at = -99; for (let t = 0; t < runTime(cuts); t += 0.05) { const q = playAt(cuts, t); assert(q.at > at && q.speed > 0); at = q.at; }
  },
  'emotes: shown to everyone, not too often'() {
    const { g, a } = duel(); for (const bad of [-1, 6, 1.5, 'length', null, undefined]) assert(!g.emote(a, bad)); assert(g.emote(a, 2)); assert(!g.emote(a, 2), 'too soon'); assert.deepEqual(g.fx.filter((e) => e.k === 'emote'), [{ k: 'emote', i: a.id, n: 2 }]);
    run(g, 60); a.alive = false; assert(g.emote(a, 0), 'the dead may heckle'); g.toLobby(); run(g, 60); assert(!g.emote(a, 0)); for (const e of EMOTES) assert(e.text && e.eyes < STYLES.eyes && e.mouth < STYLES.mouths);
  },
  'bumpers leave room to get past, and start clear of everyone'() {
    let small = 0;
    for (const m of reg.maps.values()) for (const h of m.hazards.filter((q) => q.type === 'bumper')) {
      small += h.r < 25; for (const [x, y] of m.spawns) assert(Math.hypot(x - h.x, y - h.y) > h.r + 60, `${m.id} spawn`);
      for (let t = 0; t < 600; t += 10) for (const s of solidsAt(m, t)) assert(Math.hypot(h.x - Math.min(s.x + s.w, Math.max(s.x, h.x)), h.y - Math.min(s.y + s.h, Math.max(s.y, h.y))) > h.r + 44, `${m.id} ${h.x},${h.y}`);
    }
    assert.equal(small, 12);
  },
  'bullets bounce off bumpers'() {
    const table = (cards = [], more = {}) => { const d = duel(cards); rig(d.g, { hazards: [{ type: 'bumper', x: 700, y: 400, r: 40, ...more }] }); run(d.g, 1); return d; };
    const fire = (d, y, opts = {}) => d.g.spawnBullet(d.a, 0, { x: 560, y, gravity: 0, ...opts });
    let d = table(), s = fire(d, 400); run(d.g, 10); assert(!s.dead && s.vx < -990 && Math.abs(s.vy) < 1, 'straight back'); assert.equal(s.bounces, 0); assert(d.g.fx.some((e) => e.k === 'ping'));
    d = table(); s = fire(d, 375); run(d.g, 12); assert(s.vy < -300, `glances upward: ${s.vy}`); assert(Math.abs(Math.hypot(s.vx, s.vy) - 1000) < 1, 'same speed'); let gap = 999; run(d.g, 5, () => { gap = Math.min(gap, Math.hypot(s.x - 700, s.y - 400)); }); assert(gap >= 45);
    d = table(); s = fire(d, 300); run(d.g, 14); assert(s.vx === 1000, 'a miss is a miss');
    d = table(full('trick-shot')); s = fire(d, 400); const had = s.damage, left = s.bounces; run(d.g, 10); assert(s.damage > had * 1.3); assert.equal(s.bounces, left, 'free bounce');
    d = table(['ghost-rounds']); s = fire(d, 400); run(d.g, 14); assert(s.vx > 0, 'ghost shots pass through');
    d = table([], { x: 640, to: [900, 400], seconds: 2 }); s = fire(d, 400); run(d.g, 60); assert(!s.dead || s.x < 640, 'moving ones too');
    d = table(['black-ice']); fire(d, 400); run(d.g, 12); assert.equal(d.g.zones.length, 0, 'no ice in midair');
    d = duel(full('trick-shot')); rig(d.g, { hazards: [{ type: 'bumper', x: 600, y: 400, r: 30 }, { type: 'bumper', x: 700, y: 400, r: 30 }] }); run(d.g, 1); s = d.g.spawnBullet(d.a, 0, { x: 650, y: 400, gravity: 0 }); const dmg = s.damage; run(d.g, 200); assert(s.bumps > 20 && s.damage < dmg * 1.4 ** 6 + 1, 'no endless damage between two bumpers'); run(d.g, 260); assert(s.dead);
  },
  'teams: lobby setup, colours and balance'() {
    const g = new Game(reg, { random }), ps = Array.from({ length: 5 }, (_, i) => g.addPlayer(`P${i}`));
    assert.deepEqual(ps.map((p) => p.team), [0, 0, 0, 0, 0]); g.configure({ teams: 1 }); g.configure({ teams: 9 }); g.configure({ teams: 'x' }); assert.equal(g.teams, 0);
    assert(!g.setTeam(ps[0], 1), 'no teams yet'); g.configure({ teams: 2 }); assert.deepEqual(ps.map((p) => p.team), [1, 2, 1, 2, 1]);
    assert.equal(g.addPlayer('late').team, 2, 'joins the smaller team'); assert.equal(new Set(g.players.map((p) => p.color)).size, 6);
    for (const bad of [0, 3, 1.5, '1', null]) assert(!g.setTeam(ps[0], bad)); assert(!g.setTeam(undefined, 1));
    for (const p of g.players) { g.setTeam(p, 1); assert(TEAMS[0].shades.includes(p.color)); } assert.equal(new Set(g.players.map((p) => p.color)).size, 6); assert(!g.start(), 'one team is not a match');
    g.configure({ teams: 3 }); g.setTeam(ps[0], 3); g.setTeam(ps[1], 2); g.configure({ teams: 2 }); assert.equal(ps[0].team, 2); assert.equal(g.state().teams, 2);
    g.configure({ teams: 0 }); assert(g.players.every((p) => p.team === 0)); assert.equal(new Set(g.players.map((p) => p.color)).size, 6);
    g.configure({ friendlyFire: false }); assert.equal(g.state().friendlyFire, false); g.configure({ friendlyFire: 1 }); assert.equal(g.rules.friendlyFire, 0); assert.equal(reg.rules.friendlyFire, 1, 'other rooms unaffected');
    g.start(); assert(!g.setTeam(ps[0], 1)); assert(!g.configure({ teams: 2 }));
  },
  'teams: the last team standing wins, together'() {
    const g = new Game(reg, { random }), [a, b, c, d] = ['A', 'B', 'C', 'D'].map((n) => g.addPlayer(n)); g.configure({ teams: 2, toWin: 2 }); g.start();
    const left = (t) => Math.max(...g.players.filter((p) => p.team === t).map((p) => p.x)), right = (t) => Math.min(...g.players.filter((p) => p.team === t).map((p) => p.x)); assert(left(1) <= right(2) || left(2) <= right(1), 'start side by side');
    run(g, 125); g.damage(a, 999); run(g, 2); assert.equal(g.phase, 'fight', 'teammate still up'); g.damage(b, 999); run(g, 2); assert.equal(g.phase, 'fight'); g.damage(d, 999); run(g, 2); assert.equal(g.phase, 'roundEnd');
    assert.deepEqual([a, b, c, d].map((p) => p.wins), [1, 0, 1, 0]); assert.equal(g.state().winTeam, 1); run(g, 115); assert.equal(g.phase, 'pick'); assert.deepEqual([g.turn.id, ...g.pickQueue].sort(), [b.id, d.id].sort());
    assert.equal(g.addPlayer('E').wins, 1, 'a late joiner shares the score'); const e = g.players.at(-1); assert.equal(e.team, 1); g.removePlayer(c.id);
    for (let i = 0; i < 2; i++) { g.pick(g.player(g.turn.id), 0); run(g, 75); } run(g, 125); g.damage(b, 999); g.damage(d, 999); run(g, 117); assert.equal(g.phase, 'matchEnd'); const r = g.state().report; assert.deepEqual(r.slice(0, 2).map((x) => x.id).sort(), [a.id, e.id].sort());
    g.toLobby(); assert.equal(g.state().winTeam, 0); g.start(); g.removePlayer(b.id); assert.notEqual(g.phase, 'lobby'); g.removePlayer(d.id); assert.equal(g.phase, 'lobby', 'nobody left to fight');
  },
  'friendly fire: shots, blasts, barrels and targeting'() {
    const pals = (ff, cards = []) => { const d = duel(cards); d.a.team = d.b.team = 1; d.g.rules.friendlyFire = ff; const c = d.g.addPlayer('C'); c.team = 2; Object.assign(c, newBody(1500, 778), { active: true, alive: true, hp: 100 }); return { ...d, c }; };
    for (const ff of [1, 0]) {
      let d = pals(ff); d.b.x = 640; const s = d.g.spawnBullet(d.a, 0, { gravity: 0 }); run(d.g, 20); assert.equal(d.b.hp, ff ? 72 : 100); assert.equal(s.dead, !!ff, 'flies past'); assert.equal(d.a.tally.dealt, 0); assert.equal(d.a.tally.teamDamage, ff ? 28 : 0);
      run(d.g, 45); assert.equal(d.c.hp, ff ? 100 : 72, 'and hits the enemy behind');
      d = pals(ff); const vx = d.b.vx; d.g.blast(d.b.x + 20, d.b.y, 100, 30, d.a); assert.equal(d.b.hp < 100, !!ff); assert.equal(d.b.vx !== vx, !!ff, 'no shove either');
      d = pals(ff); d.g.addBarrel(d.b.x + 40, 780, d.a.id); d.g.burstBarrel(d.g.barrels[0]); assert(d.b.hp < 100, 'barrels do not care');
      d = pals(ff); const o = d.g.spawnBullet(d.a, -Math.PI / 2, { speed: 600 }); run(d.g, 120); assert.equal(d.a.hp, ff ? 72 : 100, 'own shot'); assert(o);
      d = pals(ff, ['leech']); d.a.hp = 50; d.b.x = 640; d.g.spawnBullet(d.a, 0, { gravity: 0 }); run(d.g, 20); assert.equal(d.a.hp, 50, 'no feeding on friends');
      d = pals(ff, ['cactus-suit']); d.b.x = 440; run(d.g, 30); assert.equal(d.b.hp, 100, 'auras skip teammates');
      d = pals(ff); assert.equal(d.g.hostile(d.a, d.b), false); assert.equal(nearestEnemy(d.g, d.a), d.c); const h = d.g.spawnBullet(d.a, 0, { homing: 5, gravity: 0, y: 500 }); d.g.steer(h, 1 / 60); assert.equal(Math.round(h.vy), 0, 'does not home on a teammate');
    }
  },
  'teams of bots finish matches, with friendly fire on and off'() {
    for (const [teams, ff, n] of [[2, true, 4], [2, false, 6], [3, true, 6]]) {
      const g = new Game(reg, { random }); for (let i = 0; i < n; i++) g.addPlayer(`B${i}`, true); g.configure({ teams, friendlyFire: ff, toWin: 2 }); g.start(); let ticks = 0;
      while (g.phase !== 'matchEnd') { g.tick(); g.fx = []; assert(++ticks < 60 * 60 * 15, `stuck in ${g.phase}`); } const hurt = g.players.reduce((k, p) => k + p.tally.teamDamage, 0), dealt = g.players.reduce((k, p) => k + p.tally.dealt, 0);
      if (!ff) assert(hurt < dealt); console.log(`     ${teams} teams of ${n / teams}, friendly fire ${ff ? 'on' : 'off'}: ${g.roundNo} rounds, ${Math.round(ticks / 60 / g.roundNo)}s each, ${Math.round(100 * hurt / (hurt + dealt))}% of damage to teammates`);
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
  'six bots with random mythics on every map: no errors, still fast'() {
    const ids = [...reg.cards.values()].filter((c) => c.kind === 'mythic').map((c) => c.id); let worst = 0, k = 0;
    for (const m of reg.maps.values()) {
      const g = new Game(reg, { random }); for (let i = 0; i < 6; i++) g.addPlayer(`B${i}`, true);
      g.start(); for (const p of g.players) { p.cards = [...full(ids[k++ % ids.length]), ...parts(ids[(k * 5) % ids.length])]; g.rebuildStats(p); } g.startRound(); g.setMap(m);
      g.players.forEach((p, i) => Object.assign(p, newBody(...m.spawns[i]), { hp: p.stats.maxHp })); g.phase = 'fight'; g.phaseT = 0;
      const t0 = Date.now(); let n = 0; while (g.phase === 'fight' && n++ < 1500) { g.tick(); assert(JSON.stringify(g.snapshot()).length < 40000); g.fx = []; }
      worst = Math.max(worst, (Date.now() - t0) / n); assert(!g.badMods, [...g.badMods ?? []].join());
    }
    console.log(`     slowest map: ${worst.toFixed(2)}ms per tick (budget 16)`); assert(worst < 6);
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

// `node test/sim.test.js 2/3` runs the second third, so shards can run side by side.
const [part, of] = (process.argv[2] ?? '1/1').split('/').map(Number);
let failed = 0;
for (const [name, fn] of Object.entries(tests).filter((_, i) => i % of === part - 1)) {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.stack}`); }
}
process.exit(failed ? 1 : 0);
