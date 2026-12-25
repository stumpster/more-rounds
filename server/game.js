// The whole match, server-side. No networking in here: feed it inputs, call
// tick() 60 times a second, read snapshot() and state().

import { TICK, WORLD, BTN, newBody, copyBody, stepPlayer, boxHits, tiltContact } from '../shared/physics.js';
import { chainLine } from '../shared/slab.js';
import { TEAMS } from '../shared/teams.js';
import { POTG_TITLE, potgCuts, runTime } from '../shared/cuts.js';
import { EMOTES } from '../shared/emotes.js';
import { solidsAt, hazardAt, carry, pitAt, pitIsFull, cycleOf, fansAt, windAt } from '../shared/world.js';
import { OFFER_WEIGHT, MYTHIC_PIECE_WEIGHT } from '../content/base.js';
import { CAST, EYES, HATS, INTROS, MOUTHS } from '../content/cast.js';
import { botInput } from './bot.js';
import { newTally, buildReport } from './tally.js';

const COLORS = ['#ff7a3d', '#4db5ff', '#b6e04b', '#ff6fae', '#ffd23f', '#a58bff'];
const MAX_QUEUED_INPUTS = 12;
const STARVE_TICKS = 12;
const MAX_BULLETS = 400;
const MAX_ZONES = 90;
const BULLET_LIFE = 7;
const CLEAR = 32;           // px a shot must get from its owner's body, or shield, before it can hurt them
const MAX_BUMP_HOOKS = 6;   // bumper hits per shot that count as bounces for cards
const POISON_TIME = 3;
const BARREL = { r: 20, hp: 24, gravity: 1800, blast: 125, hardLanding: 900 };   // lands faster than this: bang
const MAX_BARRELS = 24;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round1 = (v) => Math.round(v * 10) / 10;

export class Game {
  constructor(registry, { random = Math.random } = {}) {
    this.reg = registry;
    this.rules = { ...registry.rules };   // each room can have its own settings
    this.random = random;
    this.players = [];
    this.bullets = [];
    this.zones = [];         // mines, black holes, incoming meteors...
    this.mythics = [];       // unlocked during the latest picks
    this.fx = [];
    this.phase = 'lobby';
    this.phaseT = 0;
    this.tickNo = 0;
    this.roundNo = 0;
    this.nextId = 1;
    this.teams = 0;          // how many teams; 0 is everyone for themselves
    this.lastTeam = 0;
    this.lastKill = null;    // { victim, killer, k: tick, x, y }
    this.kills = [];         // this round's: { k, killer, victim }
    this.best = null;        // best moment of the match: { id, star, kills: [{ k, victim }], label, score }
    this.moment = null;      // the latest one
    this.potg = null;        // the best moment while it is being shown
    this.replay = null;      // the kill being replayed, and who wants to skip it
    this.turn = null;        // whose turn it is to pick: { id, offers, chosen, mythic, n }
    this.pickQueue = [];     // ids still to come
    this.setMap([...registry.maps.values()][0]);
    this.dirty = true;       // state() changed and should be broadcast
  }

  /** Load a map in its starting position. */
  setMap(map) {
    this.map = map;
    this.turns = map.hazards.map(() => null);   // fans a button has turned round
    this.fans = fansAt(map, 0, this.turns);
    this.bumpers = [];       // { x, y, r, vx, vy } this tick
    this.roundTick = 0;
    this.pitY = WORLD.h;
    this.broke = map.hanging.map((h) => h.chains.map(() => -1));
    this.slamT = map.hanging.map(() => 0);
    this.chains = map.hanging.map((h) => h.chains.map(() => h.chainHp));
    this.walls = map.walls.map((w) => w.hp);
    this.smashed = map.walls.map(() => -1);
    this.pressed = map.buttons.map(() => -1);
    this.jobs = [];          // things a button has set in motion: { at: tick, run }
    this.solids = solidsAt(map, 0, this.broke, this.smashed, this.pressed);
    // One entry per hazard; only balls have one. `loose` is { x, y, vx, vy } once the chain is gone.
    this.balls = map.hazards.map((h) => h.type === 'ball' ? { hp: h.chainHp, loose: null, gone: false } : null);
    this.barrels = [];
    for (const b of map.barrels) this.addBarrel(b.x, b.y);
  }

  // ---------- roster ----------

  addPlayer(name, bot = false) {
    if (this.players.length >= this.rules.maxPlayers) return null;
    const team = this.teams ? this.smallestTeam() : 0;
    const p = {
      id: this.nextId++, name, bot, team, color: this.freeColor(team),
      face: this.rollFace(),
      wins: 0, cards: [], stats: null, hooks: [], tally: newTally(), shieldIdle: false,
      ...newBody(WORLD.w / 2, -200),
      active: false, alive: false, hp: 0, livesLeft: 0, aim: 0, bits: 0,
      ammo: 0, sinceShot: 0, fireCd: 0, burstLeft: 0, burstT: 0,
      shieldT: 0, shieldCd: 0, shieldHeld: false, echoes: [], dots: [], hazardT: 0,
      sunT: 0, parryT: 0, thawT: 0, pitT: 0, roofT: 0, blinkFrom: null, mem: {},   // mem: scratch space for cards, wiped each round
      queue: [], ack: 0, starved: 0,
      offers: null, picksLeft: 0, rerolls: this.rules.rerolls, diedAt: 0, emoteAt: -999, botThink: {},
    };
    if (team) p.wins = Math.max(0, ...this.players.filter((o) => o.team === team).map((o) => o.wins));   // joined mid-match
    this.rebuildStats(p);
    this.players.push(p);
    this.dirty = true;
    return p;
  }

  /** Random eyes, mouth and hat, avoiding any already in the room while there are spares. */
  rollFace() {
    const spare = (n, part) => {
      const all = Array.from({ length: n }, (_, i) => i), free = all.filter((i) => !this.players.some((p) => p.face[part] === i));
      return this.pickOne(free.length ? free : all);
    };
    return { eyes: spare(EYES, 'eyes'), mouth: spare(MOUTHS, 'mouth'), hat: spare(HATS, 'hat') };
  }

  /** A new random face, hat and colour. Lobby only. */
  restyle(p) {
    if (this.phase !== 'lobby') return false;
    p.face = this.rollFace();
    const free = (p.team ? TEAMS[p.team - 1].shades : COLORS).filter((c) => !this.players.some((o) => o.color === c));
    if (free.length) p.color = this.pickOne(free);
    this.dirty = true;
    return true;
  }

  removePlayer(id) {
    this.players = this.players.filter((p) => p.id !== id);
    this.dirty = true;
    // The results stay up for whoever is left.
    if (!['lobby', 'potg', 'matchEnd'].includes(this.phase) && this.sides(this.players) < 2) this.toLobby();
    else if (this.phase === 'pick' && this.turn?.id === id) this.nextPick();
  }

  // ---------- teams ----------

  /** Same player, or same team. Cards should not pick allies as targets. */
  allied(a, b) { return !!a && !!b && (a === b || (a.team > 0 && a.team === b.team)); }
  hostile(a, b) { return !this.allied(a, b); }
  /** Is `victim` a teammate whom the friendly fire setting protects from `attacker`? */
  spares(attacker, victim) { return !this.rules.friendlyFire && attacker !== victim && this.allied(attacker, victim); }
  /** How many teams (or lone players) `list` is made of. */
  sides(list) { return new Set(list.map((p) => p.team ? `t${p.team}` : p.id)).size; }
  /** Was `p` on the side that took the last round? */
  won(p) { return p.id === this.lastWinner || (p.team > 0 && p.team === this.lastTeam); }

  smallestTeam() {
    const size = (t) => this.players.filter((p) => p.team === t).length;
    return Array.from({ length: this.teams }, (_, i) => i + 1).reduce((a, b) => size(b) < size(a) ? b : a);
  }

  freeColor(team) {
    const all = team ? TEAMS[team - 1].shades : COLORS, used = new Set(this.players.map((p) => p.color));
    return all.find((c) => !used.has(c)) ?? all[0];
  }

  joinTeam(p, team) {
    p.team = team;
    p.color = null;
    p.color = this.freeColor(team);
  }

  /** Move a player to another team. Lobby only. */
  setTeam(p, team) {
    if (this.phase !== 'lobby' || !p || !Number.isInteger(team) || team < 1 || team > this.teams) return false;
    if (p.team !== team) this.joinTeam(p, team);
    this.dirty = true;
    return true;
  }

  setTeams(count) {
    if (count === this.teams) return;
    const fresh = !this.teams;
    this.teams = count;
    this.players.forEach((p, i) => {
      if (!count) p.color = null;
      if (!count || fresh) this.joinTeam(p, count && i % count + 1);
      else if (p.team > count) { p.team = 0; this.joinTeam(p, this.smallestTeam()); }
    });
  }

  player(id) { return this.players.find((p) => p.id === id); }

  rebuildStats(p) {
    const s = { ...this.reg.baseStats };
    for (const id of p.cards) {
      try { this.reg.cards.get(id)?.apply(s); } catch (e) { this.modError(id, e); }
    }
    // Whatever cards do, keep the simulation inside sane limits.
    for (const k in s) if (!Number.isFinite(s[k])) s[k] = this.reg.baseStats[k] ?? 0;
    s.maxHp = Math.max(1, s.maxHp);
    s.size = clamp(s.size, 12, 44);
    s.moveSpeed = clamp(s.moveSpeed, 80, 1200);
    s.jumpSpeed = clamp(s.jumpSpeed, 200, 1300);
    s.jumps = clamp(Math.round(s.jumps), 1, 10);
    s.damage = Math.max(1, s.damage);
    s.bulletSize = clamp(s.bulletSize, 2, 40);
    s.bulletSpeed = clamp(s.bulletSpeed, 150, 4000);
    s.fireCooldown = Math.max(0.05, s.fireCooldown);
    s.reloadTime = Math.max(0.2, s.reloadTime);
    s.ammo = clamp(Math.round(s.ammo), 1, 60);
    s.pellets = clamp(Math.round(s.pellets), 1, 30);
    s.burst = clamp(Math.round(s.burst), 1, 12);
    s.shieldCooldown = Math.max(0.6, s.shieldCooldown);
    s.shieldTime = clamp(s.shieldTime, 0.05, 1.5);
    s.slow = clamp(s.slow, 0, 0.8);
    s.poise = Math.max(0, s.poise);
    p.stats = s;
    p.hooks = p.cards.map((id) => ({ id, hooks: this.reg.cards.get(id)?.hooks ?? {} }));
  }

  modError(id, e) {
    this.badMods ??= new Set();
    if (!this.badMods.has(id)) console.error(`card "${id}" threw:`, e);
    this.badMods.add(id);
  }

  /** Run a card hook for every copy of every card in `list`. */
  run(list, name, ctx) {
    for (const { id, hooks } of list) {
      if (!hooks[name]) continue;
      try { hooks[name]({ game: this, ...ctx }); } catch (e) { this.modError(id, e); }
    }
  }

  // ---------- match flow ----------

  setPhase(phase, seconds = 0) {
    this.phase = phase;
    this.phaseT = seconds;
    this.dirty = true;
  }

  /** Lobby settings from the host. Ignores anything that is not a sensible whole number. */
  configure({ toWin, picks, teams, friendlyFire }) {
    if (this.phase !== 'lobby') return false;
    if (Number.isInteger(toWin)) this.rules.roundsToWin = clamp(toWin, 1, 15);
    if (Number.isInteger(picks)) this.rules.picksPerRound = clamp(picks, 1, 5);
    if (teams === 0 || (Number.isInteger(teams) && teams >= 2 && teams <= TEAMS.length)) this.setTeams(teams);
    if (typeof friendlyFire === 'boolean') this.rules.friendlyFire = friendlyFire ? 1 : 0;
    this.dirty = true;
    return true;
  }

  start() {
    if (this.phase !== 'lobby' || this.sides(this.players) < 2) return false;
    for (const p of this.players) { p.wins = 0; p.cards = []; p.rerolls = this.rules.rerolls; p.tally = newTally(); this.rebuildStats(p); }
    this.report = this.best = this.moment = null;
    this.roundNo = 0;
    this.lastWinner = null;
    this.lastTeam = 0;
    this.startRound();
    if (this.rules.introSeconds > 0) {
      const cast = this.shuffle([...CAST]);
      const styles = this.shuffle(Array.from({ length: INTROS }, (_, i) => i));
      this.intro = {
        seconds: this.rules.introSeconds, skips: [],
        cards: this.players.map((p, i) => ({ id: p.id, nick: cast[i % cast.length][0], line: cast[i % cast.length][1], style: styles[i % INTROS] })),
      };
      this.setPhase('intro', this.rules.introSeconds * this.players.length);
    }
    return true;
  }

  /** The intro and the replays end early once every human has asked to skip them. */
  skip(p) {
    const show = this.phase === 'intro' ? this.intro : this.phase === 'killcam' ? this.replay : this.phase === 'potg' ? this.potg : null;
    if (!show || show.skips.includes(p.id)) return;
    show.skips.push(p.id);
    this.dirty = true;
    if (!this.players.every((o) => o.bot || show.skips.includes(o.id))) return;
    if (this.phase === 'intro') this.setPhase('countdown', this.rules.countdownSeconds);
    else if (this.phase === 'potg') this.endMatch();
    else this.afterRound();
  }

  /** Pull a face that everyone can see. */
  emote(p, n) {
    if (!EMOTES[n] || !Number.isInteger(n) || ['lobby', 'intro'].includes(this.phase) || this.tickNo - p.emoteAt < 60) return false;
    p.emoteAt = this.tickNo;
    this.fxAdd({ k: 'emote', i: p.id, n });
    return true;
  }

  toLobby() {
    this.bullets = [];
    this.zones = [];
    this.mythics = [];
    this.turn = this.replay = this.lastKill = this.potg = null;
    this.pickQueue = [];
    for (const p of this.players) { p.alive = p.active = false; p.offers = null; p.cards = []; p.wins = 0; this.rebuildStats(p); }
    this.lastWinner = null;
    this.lastTeam = 0;
    this.setPhase('lobby');
  }

  startRound() {
    this.roundNo++;
    const maps = [...this.reg.maps.values()];
    const others = maps.filter((m) => m !== this.map);
    this.setMap(this.pickOne(others.length ? others : maps));
    this.bullets = [];
    this.zones = [];
    this.lastWinner = null;
    this.lastTeam = 0;
    this.turn = this.replay = this.lastKill = this.moment = null;
    this.kills = [];
    const order = this.shuffle([...this.players]);
    const spots = order.map((_, i) => this.map.spawns[i % this.map.spawns.length]);
    if (this.teams) {   // teammates start side by side
      const rank = this.shuffle([1, 2, 3]);
      order.sort((a, b) => rank.indexOf(a.team) - rank.indexOf(b.team));
      spots.sort((a, b) => a[0] - b[0]);
    }
    order.forEach((p, i) => {
      p.tally.rounds++;
      const [x, y] = spots[i];
      Object.assign(p, newBody(x, y), {
        active: true, alive: true, hp: p.stats.maxHp, livesLeft: p.stats.lives,
        ammo: p.stats.ammo, sinceShot: 0, fireCd: 0, burstLeft: 0, shieldT: 0, shieldCd: 0,
        sunT: 0, parryT: 0, thawT: 0, pitT: 0, roofT: 0, blinkFrom: null, mem: {}, hazardT: 0, echoes: [], dots: [], offers: null, bits: 0, aim: x < WORLD.w / 2 ? 0 : Math.PI,
      });
    });
    // Give everyone time to read what just got unlocked.
    this.setPhase('countdown', this.rules.countdownSeconds + (this.mythics.length ? 2.5 : 0));
    for (const m of this.mythics) this.fxAdd({ k: 'mythic', i: m.player });
    for (const p of this.players) this.run(p.hooks, 'onRoundStart', { player: p });
  }

  endRound(winner) {
    this.lastWinner = winner?.id ?? null;
    this.lastTeam = winner?.team ?? 0;
    for (const p of this.players) if (this.won(p)) p.wins++;   // the whole team, fallen or not
    if (this.matchWon() && this.moment && this.won(this.player(this.moment.star) ?? {})) { this.moment.score += 6; this.consider(this.moment); }
    this.setPhase('roundEnd', this.rules.roundEndSeconds);
  }

  /** The round is over and has been shown: on to the results or the upgrades. */
  afterRound() {
    this.replay = null;
    if (!this.matchWon()) this.startPicks();
    else if (this.best && this.rules.playOfTheGame) {
      this.potg = { ...this.best, seconds: POTG_TITLE + runTime(potgCuts(this.best.kills)), skips: [] };
      this.setPhase('potg', this.potg.seconds);
    } else this.endMatch();
  }

  matchWon() { return this.players.some((p) => this.won(p) && p.wins >= this.rules.roundsToWin); }

  /** Score a kill as a candidate for the Play of the Game. `b` is the bullet, if it was one. */
  rateKill(victim, killer, b) {
    const k = this.tickNo, one = [{ k, victim: victim.id }];
    if (!killer || !this.hostile(killer, victim)) {
      const [score, label] = !killer ? [2, 'Beaten by the level'] : killer === victim ? [6, 'Own goal'] : [7, 'Friendly fire'];
      this.consider({ star: (killer ?? victim).id, kills: one, label, score });
      return;
    }
    this.kills.push({ k, killer: killer.id, victim: victim.id });
    const chain = this.kills.filter((q) => q.killer === killer.id && k - q.k <= 240).map((q) => ({ k: q.k, victim: q.victim }));
    const extras = [
      [14, 'From beyond the grave', !killer.alive],
      [12, 'Returned to sender', b?.shieldBounces > 0],
      [9, 'Off the bumper', b?.bumps > 0],
      [8, 'Trick shot', b?.ricochets > 0],
      [7, 'One hit from death', killer.alive && killer.hp < killer.stats.maxHp * 0.2],
      [7, 'From downtown', b?.travelled > 850],
      [5, 'Dogfight', killer.on < 0 && victim.on < 0],
    ].filter((e) => e[2]);
    const names = ['', '', 'Double kill', 'Triple kill', 'Quadruple kill', 'Total wipeout'];
    this.consider({ star: killer.id, kills: chain, label: names[chain.length] || extras[0]?.[1] || 'Clean kill',
      score: 10 + 18 * (chain.length - 1) + extras.reduce((n, e) => n + e[0], 0) });
  }

  /** Later moments win ties: they mattered more. */
  consider(m) {
    m.id ??= this.nextId++;
    this.moment = m;
    if (!this.best || m.score >= this.best.score) this.best = m;
  }

  endMatch() {
    this.report = buildReport(this.players, this.players.filter((p) => this.won(p)).map((p) => p.id), this.roundNo, this.random);
    this.setPhase('matchEnd');
  }

  startPicks() {
    this.mythics = [];
    this.turn = null;
    for (const p of this.players) { p.offers = null; p.picksLeft = this.won(p) ? 0 : this.rules.picksPerRound; }
    // Whoever is furthest behind goes first, then whoever fell first.
    this.pickQueue = this.players.filter((p) => p.picksLeft).sort((a, b) => a.wins - b.wins || a.diedAt - b.diedAt).map((p) => p.id);
    this.nextPick();
  }

  /** Next card for the same player, or the next player, or the next round. */
  nextPick() {
    let p = this.turn && this.player(this.turn.id);
    if (!p?.picksLeft) {
      do p = this.player(this.pickQueue.shift()); while (!p && this.pickQueue.length);
      if (!p) { this.startRound(); return; }
    }
    this.offer(p, this.rollOffers(p), this.rules.picksPerRound - p.picksLeft + 1);
    this.setPhase('pick', this.rules.pickSeconds);
  }

  offer(p, offers, n) {
    p.offers = offers;
    p.botThink.pickT = 1.3 + this.random() * 1.2;
    this.turn = { id: p.id, offers, chosen: null, mythic: null, n };
    this.dirty = true;
  }

  /** Swap the cards on offer for new ones. The clock keeps running. */
  reroll(p) {
    if (this.phase !== 'pick' || !p.offers || this.turn?.id !== p.id || !(p.rerolls > 0)) return false;
    p.rerolls--;
    this.offer(p, this.rollOffers(p, p.offers), this.turn.n);
    return true;
  }

  /** `not` lists cards to leave out, as long as enough others remain. */
  rollOffers(p, not = []) {
    let pool = [...this.reg.cards.values()].filter((c) => OFFER_WEIGHT[c.kind] > 0 && !(c.unique && p.cards.includes(c.id)) && this.meetsRequirements(p, c));
    const others = pool.filter((c) => !not.includes(c.id));
    if (others.length >= this.rules.cardsOffered) pool = others;
    const wanted = this.mythicPieces(p);
    const weight = (c) => wanted.has(c.id) ? Math.max(MYTHIC_PIECE_WEIGHT, OFFER_WEIGHT[c.kind]) : OFFER_WEIGHT[c.kind];
    const out = [];
    while (out.length < this.rules.cardsOffered && pool.length) {
      let roll = this.random() * pool.reduce((n, c) => n + weight(c), 0);
      let i = 0;
      while (i < pool.length - 1 && (roll -= weight(pool[i])) > 0) i++;
      out.push(pool.splice(i, 1)[0].id);
    }
    return out;
  }

  /** Owns every required card, counting duplicates in `requires`. */
  meetsRequirements(p, card) {
    const count = (list, id) => list.filter((x) => x === id).length;
    return card.requires.every((id) => count(p.cards, id) >= count(card.requires, id));
  }

  /** Everything still missing for mythics this player is already part way to. */
  mythicPieces(p) {
    const out = new Set(), owns = (id) => p.cards.includes(id);
    if (this.mythicOf(p)) return out;
    for (const m of this.reg.cards.values()) {
      if (m.kind !== 'mythic' || owns(m.id) || !m.requires.some(owns)) continue;
      for (const id of m.requires) {
        if (owns(id)) continue;
        out.add(id);
        for (const part of this.reg.cards.get(id)?.requires ?? []) if (!owns(part)) out.add(part);
      }
    }
    return out;
  }

  mythicOf(p) { return p.cards.find((id) => this.reg.cards.get(id)?.kind === 'mythic'); }

  /** Hand over a mythic whose combos are now complete. One each: the first is kept for the match. */
  awardMythics(p) {
    if (this.mythicOf(p)) return;
    const ready = [...this.reg.cards.values()].filter((m) => m.kind === 'mythic' && this.meetsRequirements(p, m));
    if (!ready.length) return;
    const m = this.pickOne(ready);   // one card can complete two at once
    p.cards.push(m.id);
    this.mythics.push({ player: p.id, card: m.id });
  }

  pick(p, index) {
    if (this.phase !== 'pick' || !p.offers || !Number.isInteger(index) || !p.offers[index]) return false;
    p.cards.push(p.offers[index]);
    p.offers = null;
    const had = this.mythics.length;
    this.awardMythics(p);
    this.rebuildStats(p);
    p.picksLeft--;
    if (this.turn) {   // show everyone what was taken, then move on
      Object.assign(this.turn, { chosen: index, mythic: this.mythics.slice(had).at(-1)?.card ?? null });
      this.phaseT = this.rules.revealSeconds;
    }
    this.dirty = true;
    return true;
  }

  // ---------- input ----------

  queueInput(p, seq, bits, aim) {
    if (seq <= (p.queue.at(-1)?.seq ?? p.ack)) return;
    p.queue.push({ seq, bits, aim });
    if (p.queue.length > MAX_QUEUED_INPUTS) p.queue.shift();
  }

  /**
   * Clients simulate one step per input they send, so the server steps a player
   * only when an input is available. That keeps prediction exact under jitter;
   * the budget stops anyone gaining speed by flooding inputs.
   */
  consumeInputs(p) {
    p.budget = Math.min((p.budget ?? 0) + 1, 6);
    if (p.bot) { p.queue = [{ seq: 0, ...botInput(this, p) }]; p.budget = 1; }
    while (p.queue.length && p.budget >= 1) {
      const input = p.queue.shift();
      p.budget--;
      p.starved = 0;
      p.ack = input.seq;
      this.control(p, input.bits, input.aim);
      if (!p.alive) return;
    }
    if (!p.bot && ++p.starved > STARVE_TICKS) { p.budget = 0; this.control(p, 0, p.aim); }
  }

  control(p, bits, aim) {
    if (p.frozenT > 0) bits = 0;
    const counting = this.phase === 'fight';
    if (counting) { p.tally.alive++; if (!bits) p.tally.idle++; }
    p.bits = bits;
    p.aim = aim;
    stepPlayer(p, bits, p.stats, this.solids, this.fans, this.pitY);
    if (p.crushed && p.hazardT <= 0) {
      p.hazardT = 0.5;
      if (counting) p.tally.crushed++;
      this.fxAdd({ k: 'hurt', x: p.x, y: p.y, i: p.id, d: this.rules.crushDamage });
      this.damage(p, this.rules.crushDamage, null, { pierceShield: true });
      if (!p.alive) return;
    }
    if (p.fell && p.pitT <= 0) {
      p.pitT = 0.3;
      if (counting) p.tally.pits++;
      this.fxAdd({ k: 'pit', x: p.x, y: this.pitY });
      if (p.shieldT > 0) this.fxAdd({ k: 'reflect', x: p.x, y: this.pitY, i: p.id });   // blocked: free ride up
      this.damage(p, this.rules.pitDamage, null, { pierceShield: pitIsFull(this.pitY) });   // no more hiding at the very end
      if (!p.alive) return;
    }
    if (p.bonked && p.roofT <= 0) {
      p.roofT = 0.3;
      if (counting) p.tally.roof++;
      this.fxAdd({ k: 'roof', x: p.x, y: 0 });
      if (p.shieldT > 0) this.fxAdd({ k: 'reflect', x: p.x, y: 0, i: p.id });   // blocked: only the shove
      this.damage(p, this.rules.roofDamage);
      if (!p.alive) return;
    }
    const wantShield = !!(bits & BTN.SHIELD);
    if (wantShield && !p.shieldHeld && p.shieldCd <= 0) {
      this.raiseShield(p);
      if (counting) { p.tally.shields++; p.shieldIdle = true; }
    }
    p.shieldHeld = wantShield;
    if (bits & BTN.FIRE && p.fireCd <= 0 && p.ammo > 0 && p.burstLeft <= 0) {
      p.ammo--;
      p.fireCd = p.stats.fireCooldown;
      p.burstLeft = p.stats.burst;
      p.burstT = 0;
    }
  }

  // ---------- simulation ----------

  tick() {
    this.tickNo++;
    const dt = TICK;
    const hadTimer = this.phaseT > 0;
    this.phaseT = Math.max(0, this.phaseT - dt);
    const expired = hadTimer && this.phaseT === 0;

    if (this.phase === 'fight' || this.phase === 'roundEnd') this.simulate(dt);
    else for (const p of this.players) {
      p.ack = p.queue.at(-1)?.seq ?? p.ack;
      p.queue.length = 0;
      p.budget = 0;
    }

    switch (this.phase) {
      case 'intro': if (expired) this.setPhase('countdown', this.rules.countdownSeconds); break;
      case 'countdown': if (expired) this.setPhase('fight'); break;
      case 'fight': {
        const alive = this.players.filter((p) => p.alive);
        if (this.sides(alive) <= 1) this.endRound(alive[0]);
        break;
      }
      case 'roundEnd':
        if (!expired) break;
        // No kill cam if the same kill is about to be the Play of the Game.
        if (this.lastKill && this.rules.killCamSeconds > 0 && !(this.rules.playOfTheGame && this.matchWon() && this.best === this.moment)) {
          this.replay = { ...this.lastKill, seconds: this.rules.killCamSeconds, skips: [] };
          this.setPhase('killcam', this.rules.killCamSeconds);
        } else this.afterRound();
        break;
      case 'killcam': if (expired) this.afterRound(); break;
      case 'potg': if (expired) this.endMatch(); break;
      case 'pick': {
        const p = this.turn && this.player(this.turn.id);
        if (p?.offers) {
          if (expired || (p.bot && (p.botThink.pickT -= dt) <= 0)) this.pick(p, Math.floor(this.random() * p.offers.length));
        } else if (expired) this.nextPick();
        break;
      }
      // 'matchEnd' lasts until the host goes back to the lobby.
    }
  }

  simulate(dt) {
    this.moveWorld();
    for (const p of this.players) {
      if (!p.alive) { p.ack = p.queue.at(-1)?.seq ?? p.ack; p.queue.length = 0; continue; }
      const s = p.stats;
      p.fireCd = Math.max(0, p.fireCd - dt);
      p.hazardT = Math.max(0, p.hazardT - dt);
      p.sunT = Math.max(0, p.sunT - dt);
      p.parryT = Math.max(0, p.parryT - dt);
      p.thawT = Math.max(0, p.thawT - dt);
      p.pitT = Math.max(0, p.pitT - dt);
      p.roofT = Math.max(0, p.roofT - dt);
      p.shieldT = Math.max(0, p.shieldT - dt);
      p.shieldCd = Math.max(0, p.shieldCd - dt);
      p.sinceShot += dt;
      if (p.echoes.length) {
        p.echoes = p.echoes.map((t) => t - dt);
        const due = p.echoes.filter((t) => t <= 0).length;
        p.echoes = p.echoes.filter((t) => t > 0);
        for (let i = 0; i < due; i++) this.raiseShield(p, true);
      }
      if (p.ammo < s.ammo && p.sinceShot >= s.reloadTime) p.ammo = s.ammo;
      this.consumeInputs(p);
      if (!p.alive) continue;
      if (p.burstLeft > 0 && !p.frozenT && (p.burstT -= dt) <= 0) {
        p.burstLeft--;
        p.burstT = 0.07;
        this.shoot(p);
      }
      if (s.regen) this.heal(p, s.regen * dt, true);
      this.run(p.hooks, 'onTick', { player: p, dt });
      for (const d of p.dots) {
        d.t -= dt;
        this.damage(p, d.dps * dt, this.player(d.by), { pierceShield: true, quiet: true, lifesteal: d.leech });
        if (!p.alive) break;
      }
      p.dots = p.dots.filter((d) => d.t > 0);
    }
    this.stepBalls(dt);
    this.clashBalls();
    this.touchHazards();
    this.stepButtons();
    for (const b of [...this.bullets]) this.stepBullet(b, dt);
    this.stepZones(dt);
    this.stepBarrels(dt);
    this.bullets = this.bullets.filter((b) => !b.dead);
  }

  // ---------- zones: things cards leave in the world ----------

  /**
   * { type, owner, x, y, r, t, on, onTick, onEnd }. `t` is seconds to live and
   * onEnd runs when it reaches 0. `on` is a solid's index: the zone rides along.
   * Set `dead` to remove a zone without running onEnd.
   */
  addZone(z) {
    if (this.zones.length >= MAX_ZONES) return null;
    const zone = { id: this.nextId++, r: 10, t: 1, dead: false, ...z };
    if (!(zone.on >= 0)) zone.on = -1;
    zone.base = this.solids[zone.on];
    this.zones.push(zone);
    return zone;
  }

  stepZones(dt) {
    for (const z of [...this.zones]) {
      if (z.dead) continue;
      if (z.base) {
        const now = this.solids[z.on];
        if (now.gone) { z.dead = true; continue; }
        Object.assign(z, carry(z, z.base, now));
        z.base = now;
      }
      z.t -= dt;
      try {
        z.onTick?.({ game: this, zone: z, dt });
        if (z.t <= 0 && !z.dead) { z.dead = true; z.onEnd?.({ game: this, zone: z }); }
      } catch (e) { z.dead = true; this.modError(`zone ${z.type}`, e); }
    }
    this.zones = this.zones.filter((z) => !z.dead);
  }

  /** Lock a player in ice. They cannot be refrozen until 3s after thawing. */
  freeze(p, seconds) {
    if (!p.alive || p.thawT > 0 || p.frozenT > 0 || p.sunT > 0) return false;
    p.frozenT = seconds;
    p.thawT = seconds + 3;
    p.burstLeft = 0;
    this.fxAdd({ k: 'freeze', x: p.x, y: p.y, i: p.id });
    return true;
  }

  // ---------- moving map parts ----------

  moveWorld() {
    this.roundTick++;
    this.bumpers = this.map.hazards.filter((h) => h.type === 'bumper').map((h) => {
      const at = hazardAt(h, this.roundTick), was = hazardAt(h, this.roundTick - 1);
      return { x: at.x, y: at.y, r: h.r, vx: (at.x - was.x) / TICK, vy: (at.y - was.y) / TICK };
    });
    if (this.fans.length) this.fans = fansAt(this.map, this.roundTick, this.turns);
    this.pitY = pitAt(this.roundTick, this.rules.suddenDeathAfter);
    this.solids = solidsAt(this.map, this.roundTick, this.broke, this.smashed, this.pressed);
    this.map.hanging.forEach((h, i) => {
      const n = this.map.solids.length + this.map.movers.length + i;
      const s = this.solids[n];
      if (s.impact > 260 && this.roundTick > this.slamT[i]) {
        this.slamT[i] = this.roundTick + 15;
        this.fxAdd({ k: 'slam', x: s.hitX, y: s.hitY, d: Math.round(s.impact) });
      }
    });
  }

  /** Where a hazard is, `ahead` ticks from now. Null for a ball that is gone. */
  hazardPos(h, ahead = 0) {
    const ball = this.balls[this.map.hazards.indexOf(h)];
    if (ball?.gone) return null;
    if (!ball?.loose) return hazardAt(h, this.roundTick + ahead);
    return { x: ball.loose.x + ball.loose.vx * ahead * TICK, y: ball.loose.y + ball.loose.vy * ahead * TICK };
  }

  releaseBall(i) {
    const h = this.map.hazards[i], ball = this.balls[i], at = hazardAt(h, this.roundTick), was = hazardAt(h, this.roundTick - 1);
    if (ball.loose) return;
    ball.hp = 0;
    ball.loose = { x: at.x, y: at.y, vx: (at.x - was.x) / TICK, vy: (at.y - was.y) / TICK, slamT: 0 };
    this.fxAdd({ k: 'snap', x: at.x, y: at.y, x2: h.x, y2: Math.max(0, h.y) });
  }

  /** Balls break bricks and barrels they touch. Loose ones fall, bounce and roll. */
  stepBalls(dt) {
    this.balls.forEach((ball, i) => {
      if (!ball || ball.gone) return;
      const h = this.map.hazards[i], b = ball.loose;
      if (b) {
        b.vy = Math.min(1500, b.vy + 1800 * dt);
        b.slamT = Math.max(0, b.slamT - dt);
        const steps = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy) * dt / 8));
        for (let k = 0; k < steps; k++) {
          b.x += b.vx * dt / steps;
          b.y += b.vy * dt / steps;
          this.solids.forEach((s, j) => this.bumpBall(b, h.r, s, j - (this.solids.length - this.walls.length)));
          if (b.x < h.r ? b.vx < 0 : b.x > WORLD.w - h.r && b.vx > 0) b.vx *= -0.5;
        }
        if (b.y - h.r > this.pitY) { ball.gone = true; this.fxAdd({ k: 'pit', x: b.x, y: this.pitY }); return; }
      }
      const at = this.hazardPos(h);
      if (!b) this.map.walls.forEach((w, j) => {
        if (Math.hypot(at.x - clamp(at.x, w.x, w.x + w.w), at.y - clamp(at.y, w.y, w.y + w.h)) < h.r) this.hurtWall(j, 999);
      });
      for (const o of this.barrels) if (Math.hypot(o.x - at.x, o.y - at.y) < o.r + h.r) this.hurtBarrel(o, 999, null, 0.05);
    });
  }

  /** Loose balls knock into each other, and bounce off ones still on their chain. Bigger is heavier. */
  clashBalls() {
    const all = this.map.hazards.flatMap((h, i) => {
      const ball = this.balls[i], at = ball && this.hazardPos(h);
      if (!at) return [];
      const was = ball.loose ? null : hazardAt(h, this.roundTick - 1);
      return [{ r: h.r, b: ball.loose, x: at.x, y: at.y, vx: was ? (at.x - was.x) / TICK : ball.loose.vx, vy: was ? (at.y - was.y) / TICK : ball.loose.vy, inv: was ? 0 : 1 / (h.r * h.r) }];
    });
    all.forEach((p, i) => all.slice(i + 1).forEach((q) => {
      const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy), over = p.r + q.r - d, total = p.inv + q.inv;
      if (over <= 0 || !total) return;
      const nx = d ? dx / d : 1, ny = d ? dy / d : 0, into = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny;
      for (const [o, dir] of [[p, -1], [q, 1]]) {
        if (!o.b) continue;
        const share = o.inv / total * dir;
        o.b.x += nx * over * share; o.b.y += ny * over * share;
        if (into > 0) { o.b.vx += nx * into * 1.6 * share; o.b.vy += ny * into * 1.6 * share; }
      }
      if (into > 200) this.fxAdd({ k: 'slam', x: p.x + nx * p.r, y: p.y + ny * p.r, d: Math.round(into) });
    }));
  }

  /** Push a loose ball out of a solid and take the bounce. `wall` is >= 0 for bricks, which it goes through. */
  bumpBall(b, r, s, wall) {
    if (s.gone) return;
    let n = null;
    if (s.rot) n = tiltContact(b.x, b.y, r, s);
    else {
      const dx = b.x - clamp(b.x, s.x, s.x + s.w), dy = b.y - clamp(b.y, s.y, s.y + s.h), d = Math.hypot(dx, dy);
      if (d >= r) return;
      n = d > 0 ? { nx: dx / d, ny: dy / d, depth: r - d } : { nx: 0, ny: -1, depth: b.y - s.y + r };
    }
    if (!n) return;
    const into = -((b.vx - (s.vx ?? 0)) * n.nx + (b.vy - (s.vy ?? 0)) * n.ny);
    if (wall >= 0 && into > 90) {
      if (this.walls[wall] <= 0) return;   // already broken this tick
      this.hurtWall(wall, 999);
      b.vx *= 0.8; b.vy *= 0.8;
      return;
    }
    b.x += n.nx * n.depth;
    b.y += n.ny * n.depth;
    if (into <= 0) return;
    const back = into * (into > 160 ? 1.35 : 1);
    b.vx += back * n.nx;
    b.vy += back * n.ny;
    if (into > 260 && b.slamT <= 0) {
      b.slamT = 0.2;
      this.fxAdd({ k: 'slam', x: b.x - n.nx * r, y: b.y - n.ny * r, d: Math.round(into) });
    }
    if (n.ny < -0.5) b.vx += ((s.vx ?? 0) - b.vx) * 0.0012;   // rolls a long way
  }

  touchHazards() {
    for (const h of this.map.hazards) {
      if (h.type === 'fan') continue;
      const at = this.hazardPos(h), loose = this.balls[this.map.hazards.indexOf(h)]?.loose;
      if (!at || (loose && Math.hypot(loose.vx, loose.vy) < 110)) continue;   // a ball at rest is harmless
      const damage = loose ? h.looseDamage : h.damage;
      for (const p of this.players) {
        if (!p.alive || p.hazardT > 0) continue;
        let nx = 0, ny = -1;
        if (h.r) {
          const dx = p.x - at.x, dy = p.y - at.y, d = Math.hypot(dx, dy);
          if (d > h.r + p.stats.size) continue;
          if (d > 0) { nx = dx / d; ny = dy / d; }
          if (h.type === 'ball') {   // carried along by the swing
            const going = loose ? loose.vx : at.x - hazardAt(h, this.roundTick - 1).x;
            nx += Math.sign(going) * 0.8;
          }
          p.vx = nx * h.knock;
          p.vy = ny * h.knock * 0.8 - 160;
        } else {
          if (!boxHits(p.x, p.y, p.stats.size, h)) continue;
          p.vy = -h.knock;
        }
        p.rising = false;            // releasing jump must not cancel the launch
        p.hazardT = damage ? 0.45 : 0.12;
        if (damage && this.phase === 'fight' && p.shieldT <= 0) p.tally.hazards++;
        this.fxAdd({ k: damage ? 'hurt' : 'bump', x: p.x - nx * p.stats.size, y: p.y - ny * p.stats.size, i: p.id, d: damage });
        this.damage(p, damage);
      }
    }
  }

  /** Damage every chain within `reach` of a point. */
  hurtChains(amount, x, y, reach) {
    let any = false;
    this.map.hanging.forEach((h, i) => {
      h.chains.forEach((_, c) => {
        if (this.chains[i][c] <= 0) return;
        const l = chainLine(this.map, i, c, this.solids), dx = l.bx - l.ax, dy = l.by - l.ay;
        const f = clamp(((x - l.ax) * dx + (y - l.ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        if (Math.hypot(l.ax + dx * f - x, l.ay + dy * f - y) >= reach) return;
        any = true;
        this.chains[i][c] = Math.max(0, this.chains[i][c] - amount);
        if (this.chains[i][c] === 0) this.snapChain(i, c, l);
      });
    });
    this.balls.forEach((ball, i) => {
      if (!ball || ball.loose) return;
      const h = this.map.hazards[i], at = hazardAt(h, this.roundTick), dx = at.x - h.x, dy = at.y - h.y;
      const f = clamp(((x - h.x) * dx + (y - h.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      if (Math.hypot(h.x + dx * f - x, h.y + dy * f - y) >= reach) return;
      any = true;
      ball.hp -= amount;
      if (ball.hp <= 0) this.releaseBall(i);
    });
    return any;
  }

  /** Snap chain c of hanging platform i. `l` is its line, from chainLine(). */
  snapChain(i, c, l) {
    this.chains[i][c] = 0;
    this.broke[i][c] = this.roundTick;
    this.fxAdd({ k: 'snap', x: l.bx, y: l.by, x2: Math.round(l.ax), y2: Math.round(l.ay) });
  }

  // ---------- breakable walls, barrels and buttons ----------

  hurtWall(i, amount) {
    if (!(this.walls[i] > 0)) return;
    this.walls[i] = Math.max(0, this.walls[i] - amount);
    if (this.walls[i]) return;
    const w = this.map.walls[i];
    this.smashed[i] = this.roundTick;
    this.fxAdd({ k: 'smash', x: w.x, y: w.y, w: w.w, h: w.h });
  }

  /** Barrels do not block players. They fall, ride platforms, and go off when shot, blasted or dropped far. */
  addBarrel(x, y, by = null) {
    if (this.barrels.length >= MAX_BARRELS) return null;
    const b = { id: this.nextId++, x, y, r: BARREL.r, vx: 0, vy: 0, hp: BARREL.hp, fuse: 0, by, on: -1, base: null, dead: false };
    this.barrels.push(b);
    return b;
  }

  /** `by` is the id of whoever gets the credit. A fuse makes neighbours go off one after another. */
  hurtBarrel(b, amount, by, fuse = 0) {
    if (b.dead || b.hp <= 0 || !(amount > 0)) return;
    b.hp -= amount;
    if (by != null) b.by = by;
    if (b.hp > 0) return;
    if (fuse) b.fuse = fuse; else this.burstBarrel(b);
  }

  burstBarrel(b) {
    if (b.dead) return;
    b.dead = true;
    this.blast(b.x, b.y, BARREL.blast, this.rules.barrelDamage, this.player(b.by) ?? null, { knock: 1.7, echo: true, everyone: true });
  }

  stepBarrels(dt) {
    for (const b of [...this.barrels]) {
      if (b.dead) continue;
      if (b.fuse && (b.fuse -= dt) <= 0) { this.burstBarrel(b); continue; }
      if (b.rocket) {   // strapped to a rocket: straight on until it meets something
        const { vx, vy } = b.rocket;
        b.rocket.t -= dt;
        for (let i = 0; i < 3; i++) {
          b.x += vx * dt / 3; b.y += vy * dt / 3;
          if (this.solids.some((s) => boxHits(b.x, b.y, b.r * 0.8, s)) || this.players.some((p) => p.alive && p.id !== b.by && Math.hypot(p.x - b.x, p.y - b.y) < p.stats.size + b.r)) b.rocket.t = 0;
        }
        if (b.rocket.t <= 0) this.burstBarrel(b);
        continue;
      }
      if (b.on >= 0) {   // ride along
        const now = this.solids[b.on];
        if (now.gone) b.on = -1;
        else Object.assign(b, carry(b, b.base, now));
      }
      const falling = b.vy;
      b.vy = Math.min(1500, b.vy + BARREL.gravity * dt);
      if (b.on >= 0) b.vx *= 0.9;
      b.on = -1;
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b.vx), Math.abs(b.vy)) * dt / 8));
      for (let i = 0; i < steps; i++) {
        b.x += b.vx * dt / steps;
        for (const s of this.solids) if (!s.rot && boxHits(b.x, b.y, b.r, s)) { b.x = b.x < s.x + s.w / 2 ? s.x - b.r : s.x + s.w + b.r; b.vx = 0; }
        b.y += b.vy * dt / steps;
        for (let j = 0; j < this.solids.length; j++) {
          const s = this.solids[j];
          if (!boxHits(b.x, b.y, b.r, s)) continue;
          if (s.rot) {   // slides down a tilted platform
            const n = tiltContact(b.x, b.y, b.r, s), into = Math.min(0, b.vx * n.nx + b.vy * n.ny);
            b.x += n.nx * n.depth; b.y += n.ny * n.depth;
            b.vx -= into * n.nx; b.vy -= into * n.ny;
            if (n.ny > -0.55) continue;
          } else if (b.vy >= 0) { b.y = s.y - b.r; b.vy = 0; }
          else { b.y = s.y + s.h + b.r; b.vy = 0; continue; }
          b.on = j;
          b.base = s;
        }
      }
      const landed = b.on >= 0 && falling > BARREL.hardLanding;
      const onHead = falling > 500 && this.players.some((p) => p.alive && Math.hypot(p.x - b.x, p.y - b.y) < p.stats.size + b.r);
      if (landed || onHead) this.burstBarrel(b);
      else if (b.y - b.r > this.pitY) b.dead = true;
    }
    this.barrels = this.barrels.filter((b) => !b.dead);
  }

  /** Run `fn` after a delay, unless the round ends first. */
  later(seconds, fn) { this.jobs.push({ at: this.roundTick + Math.round(seconds / TICK), run: fn }); }

  buttonReady(i) {
    const b = this.map.buttons[i], since = (n) => this.pressed[n] < 0 ? Infinity : (this.roundTick - this.pressed[n]) * TICK;
    if (since(i) < b.cooldown) return false;
    if (b.does === 'drop') return this.chains[b.target].some((hp) => hp > 0);
    if (b.does === 'release') return !this.balls[b.target].loose;
    // Several buttons can share a platform; wait until it is home again.
    return b.does !== 'move' || this.map.movers[b.target].buttons.every((n) => since(n) > cycleOf(this.map.movers[b.target]));
  }

  stepButtons() {
    const due = this.jobs.filter((j) => j.at <= this.roundTick);
    this.jobs = this.jobs.filter((j) => j.at > this.roundTick);
    for (const j of due) j.run();
    this.map.buttons.forEach((b, i) => {
      if (!this.buttonReady(i)) return;
      const p = this.players.find((o) => o.alive && o.on >= 0 && boxHits(o.x, o.y, o.stats.size, { x: b.x, y: b.y - b.h, w: b.w, h: b.h }));
      if (!p) return;
      this.pressed[i] = this.roundTick;
      this.fxAdd({ k: 'press', x: b.x + b.w / 2, y: b.y, n: i });
      this[`press_${b.does}`](b, p);
    });
  }

  press_move() {}   // solidsAt() moves the platform from the press tick
  press_drop(b) {
    this.chains[b.target].forEach((hp, c) => { if (hp > 0) this.snapChain(b.target, c, chainLine(this.map, b.target, c, this.solids)); });
  }
  press_wind(b) {
    for (const i of b.target) {
      const f = this.map.hazards[i], from = windAt({ ...f, pulse: 0 }, this.roundTick, this.turns[i]);
      this.turns[i] = { at: this.roundTick, from, to: f.lasts || from > 0 ? -1 : 1 };
    }
    this.fxAdd({ k: 'whoosh' });
  }
  press_release(b) { this.releaseBall(b.target); }
  press_barrels(b, p) { b.at.forEach((x, i) => this.later(0.3 + i * 0.25, () => this.addBarrel(x, -60, p.id))); }
  press_cannon(b, p) {
    const angle = Math.atan2(b.to[1] - b.from[1], b.to[0] - b.from[0]);
    for (let i = 0; i < b.shots; i++) this.later(0.4 + i * 0.13, () => {
      if (!this.players.includes(p)) return;
      const a = angle + (this.random() - 0.5) * 0.09;
      const s = this.spawnBullet(p, a, { x: b.from[0] + Math.cos(angle) * 30, y: b.from[1] + Math.sin(angle) * 30, damage: this.rules.cannonDamage, size: 8, speed: 1050, gravity: 0, bounces: 0, homing: 0, explosion: 0, range: 0, tag: 'cannon' });
      // A plain shot: none of the presser's upgrades, and it never hits them.
      if (s) Object.assign(s, { hooks: [], growth: 0, lifesteal: 0, poison: 0, slow: 0, knockback: 1, ghost: 0, breakAt: 0, ownerSafe: true, armed: true });
      this.fxAdd({ k: 'shot', x: b.from[0], y: b.from[1], a: angle, d: 60 });
    });
  }

  // ---------- guns ----------

  shoot(p) {
    const s = p.stats;
    p.sinceShot = 0;
    for (let i = 0; i < s.pellets; i++) {
      const fan = s.pellets > 1 ? (i / (s.pellets - 1) - 0.5) * s.spread : 0;
      const jitter = (this.random() - 0.5) * s.spread * 0.4;
      const b = this.spawnBullet(p, p.aim + fan + jitter);
      if (b && this.phase === 'fight') { b.shooter = p.id; p.tally.fired++; }   // `shooter` survives being reflected
    }
    const recoil = clamp(Math.min(260, s.damage * 1.1) * s.recoil, 0, 950);
    p.vx -= Math.cos(p.aim) * recoil;
    p.vy -= Math.sin(p.aim) * recoil * 0.5;
    this.fxAdd({ k: 'shot', x: p.x, y: p.y, a: p.aim, i: p.id, d: s.damage });
    this.run(p.hooks, 'onShoot', { player: p });
  }

  /** opts overrides: damage, size, speed, gravity, bounces, homing, explosion, range, x, y, tag, shieldBounces */
  spawnBullet(p, angle, opts = {}) {
    if (this.bullets.length >= MAX_BULLETS) return null;
    const s = p.stats;
    const r = opts.size ?? s.bulletSize;
    const speed = opts.speed ?? s.bulletSpeed;
    const c = Math.cos(angle), n = Math.sin(angle);
    let x = opts.x ?? p.x, y = opts.y ?? p.y;
    if (opts.x === undefined) {
      // Start at the muzzle unless a wall is in the way, then start at the body.
      const reach = s.size + 12;
      if (![0.35, 0.7, 1].some((f) => this.solidAt(p.x + c * reach * f, p.y + n * reach * f, Math.min(r, 8)))) {
        x += c * reach; y += n * reach;
      }
    }
    const b = {
      id: this.nextId++, owner: p.id, color: p.color, x, y, r,
      vx: c * speed, vy: n * speed, g: opts.gravity ?? s.bulletGravity,
      damage: opts.damage ?? s.damage, bounces: opts.bounces ?? s.bounces,
      homing: opts.homing ?? s.homing, explosion: opts.explosion ?? s.explosion,
      growth: s.growth, lifesteal: s.lifesteal, poison: s.poison, poisonLeech: s.poisonLeech, tag: opts.tag, slow: s.slow, knockback: s.knockback,
      range: opts.range ?? s.range, travelled: 0,
      hooks: p.hooks, age: 0, dead: false, armed: false, ownerSafe: false, shieldBounces: opts.shieldBounces ?? 0,
      demolition: s.demolition, ghost: s.ghost, breakAt: s.shieldBreak, caged: false, wall: -1,
    };
    this.bullets.push(b);
    return b;
  }

  solidAt(x, y, r) {
    return this.solids.find((s) => {
      if (s.rot) return tiltContact(x, y, r, s);
      const dx = x - clamp(x, s.x, s.x + s.w), dy = y - clamp(y, s.y, s.y + s.h);
      return dx * dx + dy * dy < r * r;
    });
  }

  stepBullet(b, dt) {
    if (b.dead) return;
    b.age += dt;
    b.vy += b.g * dt;
    for (const f of this.fans) {   // wind bends shots, up to twice its own speed
      if (b.x < f.x || b.x > f.x + f.w || b.y < f.y || b.y > f.y + f.h) continue;
      const [wx, wy] = f.blow;
      if (b.vx * Math.sign(wx) < Math.abs(wx) * 2) b.vx += wx * 3.5 * dt;
      if (b.vy * Math.sign(wy) < Math.abs(wy) * 2) b.vy += wy * 3.5 * dt;
    }
    if (b.homing) this.steer(b, dt);
    this.run(b.hooks, 'onBulletTick', { bullet: b, player: this.player(b.owner), dt });
    if (b.dead) return;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy) * dt / 6));
    const h = dt / steps;
    const tr = Math.min(b.r, 8);   // big bullets still fit through gaps
    for (let i = 0; i < steps && !b.dead; i++) {
      b.x += b.vx * h;
      const ghost = b.age < b.ghost;
      let wall = !ghost && this.solidAt(b.x, b.y, tr);
      if (wall && this.ricochet(b, wall, 'vx', h, tr)) { this.strike(b, wall); if (b.dead) return; }
      b.y += b.vy * h;
      wall = !ghost && this.solidAt(b.x, b.y, tr);
      if (wall && this.ricochet(b, wall, 'vy', h, tr)) { this.strike(b, wall); if (b.dead) return; }
      if (b.caged) {
        if (b.x < tr ? b.vx < 0 : b.x > WORLD.w - tr && b.vx > 0) { b.vx *= -1; this.bounce(b); }
        if (b.y < tr ? b.vy < 0 : b.y > this.pitY - tr && b.vy > 0) { b.vy *= -1; this.bounce(b); }
        if (b.dead) return;
      }
      if (!ghost) this.hitBumpers(b, tr);
      if (b.dead) return;
      this.hitPlayers(b);
      if (!b.dead) this.hitBarrels(b);
      if (!b.dead && this.hurtChains(this.bulletDamage(b) * b.demolition, b.x, b.y, b.r + 5)) {
        this.fxAdd({ k: 'chain', x: b.x, y: b.y });
        this.killBullet(b);
      }
    }
    b.travelled += Math.hypot(b.vx, b.vy) * dt;
    if (!b.dead && b.range && b.travelled > b.range) {
      this.fxAdd({ k: 'tick', x: b.x, y: b.y, c: b.color });
      this.killBullet(b);
    }
    if (b.age > BULLET_LIFE || b.x < -100 || b.x > WORLD.w + 100 || b.y > WORLD.h + 60 || b.y < -3000) b.dead = true;
  }

  /** Turn a bullet around at a wall. False if a moving wall was already leaving it behind. */
  ricochet(b, wall, axis, h, r) {
    if (!wall.rot) {
      b[axis === 'vx' ? 'x' : 'y'] -= b[axis] * h;
      b[axis] *= -1;
      return true;
    }
    const n = tiltContact(b.x, b.y, r, wall);
    if (!n) return false;
    const rx = b.x - wall.cx, ry = b.y - wall.cy;
    b.x += n.nx * n.depth;
    b.y += n.ny * n.depth;
    const into = (b.vx - wall.vx + wall.spin * ry) * n.nx + (b.vy - wall.vy - wall.spin * rx) * n.ny;
    if (into >= 0) return false;
    b.vx -= 2 * into * n.nx;
    b.vy -= 2 * into * n.ny;
    return true;
  }

  /** A shot meets terrain: hurt it if it is breakable, then bounce or land. */
  strike(b, wall) {
    b.wall = this.solids.indexOf(wall);
    this.hurtWall(b.wall - (this.solids.length - this.walls.length), this.bulletDamage(b) * b.demolition);
    this.bounce(b);
  }

  /** Shots bounce off bumpers for free: it does not use up their own bounces. */
  hitBumpers(b, r) {
    for (const o of this.bumpers) {
      const dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy), depth = o.r + r - d;
      if (depth <= 0) continue;
      const nx = d ? dx / d : 0, ny = d ? dy / d : -1;
      const into = (b.vx - o.vx) * nx + (b.vy - o.vy) * ny;
      if (into >= 0) continue;   // already leaving
      b.x += nx * depth; b.y += ny * depth;
      b.vx -= 2 * into * nx; b.vy -= 2 * into * ny;
      this.fxAdd({ k: 'ping', x: o.x + nx * o.r, y: o.y + ny * o.r });
      b.wall = -1;               // no floor here to leave ice or mines on
      b.bumps = (b.bumps ?? 0) + 1;
      if (b.bumps <= MAX_BUMP_HOOKS) this.run(b.hooks, 'onBounce', { bullet: b, player: this.player(b.owner) });
      return;
    }
  }

  hitBarrels(b) {
    for (const o of this.barrels) {
      const dx = o.x - b.x, dy = o.y - b.y;
      // Only shots heading for it: you can shoot away from a barrel you stand beside.
      if (o.dead || o.rocket || Math.hypot(dx, dy) > o.r + b.r || dx * b.vx + dy * b.vy <= 0) continue;
      this.run(b.hooks, 'onHitBarrel', { bullet: b, barrel: o, player: this.player(b.owner) });
      if (!o.rocket) this.hurtBarrel(o, this.bulletDamage(b), b.owner);
      this.killBullet(b);
      return;
    }
  }

  bounce(b) {
    if (b.bounces-- > 0) {
      b.ricochets = (b.ricochets ?? 0) + 1;
      this.fxAdd({ k: 'tick', x: b.x, y: b.y, c: b.color });
      this.run(b.hooks, 'onBounce', { bullet: b, player: this.player(b.owner) });
    } else {
      this.fxAdd({ k: 'tick', x: b.x, y: b.y, c: b.color });
      this.killBullet(b);
      this.run(b.hooks, 'onLand', { bullet: b, player: this.player(b.owner) });
    }
  }

  killBullet(b, except) {
    if (b.dead) return;
    b.dead = true;
    if (b.explosion) this.blast(b.x, b.y, this.blastRadius(b), this.bulletDamage(b) * 0.7, this.player(b.owner), { except });
  }

  bulletDamage(b) { return b.damage * (1 + b.growth * b.age); }

  /** Blast area follows the shot's damage: a basic shot gives `size`, four times the damage doubles it. */
  blastRadius(b, size = b.explosion) {
    return Math.min(320, size * clamp(Math.sqrt(this.bulletDamage(b) / this.reg.baseStats.damage), 0.5, 2.5));
  }

  steer(b, dt) {
    let best = null, bestD = 650;
    const owner = this.player(b.owner);
    for (const p of this.players) {
      if (!p.alive || p.id === b.owner || this.allied(owner, p)) continue;
      const d = Math.hypot(p.x - b.x, p.y - b.y);
      if (d < bestD) { best = p; bestD = d; }
    }
    if (!best) return;
    const speed = Math.hypot(b.vx, b.vy), cur = Math.atan2(b.vy, b.vx);
    let diff = Math.atan2(best.y - b.y, best.x - b.x) - cur;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const a = cur + clamp(diff, -b.homing * dt, b.homing * dt);
    b.vx = Math.cos(a) * speed;
    b.vy = Math.sin(a) * speed;
  }

  hitPlayers(b) {
    for (const p of this.players) {
      if (!p.alive) continue;
      const dist = Math.hypot(p.x - b.x, p.y - b.y);
      if (p.id === b.owner) {
        // Harmless to its owner until it has cleared them.
        if (!b.armed) { b.armed = dist > p.stats.size + Math.max(CLEAR, p.stats.shieldRadius + 4) + b.r; continue; }
        if (b.ownerSafe || !this.rules.friendlyFire) continue;
      } else if (this.spares(this.player(b.owner), p)) continue;   // flies past teammates
      const breaks = b.breakAt > 0 && b.age >= b.breakAt;
      if (p.shieldT > 0 && !breaks) {
        if (dist < p.stats.size + p.stats.shieldRadius + b.r) { this.reflect(b, p); return; }
      } else if (dist < p.stats.size + b.r) {
        if (p.stats.autoParry && p.parryT <= 0 && !p.frozenT && !breaks) {
          p.parryT = p.stats.autoParry;
          this.reflect(b, p);
          return;
        }
        const attacker = this.player(b.owner);
        if (this.phase === 'fight') {
          if (b.owner === p.id) p.tally.selfHits++;
          else if (b.shooter === p.id) p.tally.returned++;
          else if (this.allied(attacker, p)) attacker.tally.teamHits++;
          else if (b.shooter === b.owner && attacker) attacker.tally.hits++;
        }
        const blocked = p.shieldT > 0, wasSlowed = p.slowT > 0;
        const dmg = this.bulletDamage(b) * (blocked ? 0.5 : 1);
        const speed = Math.hypot(b.vx, b.vy) || 1;
        const push = Math.min(900, 130 + dmg * 4) * b.knockback / (1 + p.stats.poise);
        p.vx += b.vx / speed * push;
        p.vy += b.vy / speed * push * 0.6 - 60 * b.knockback / (1 + p.stats.poise);
        if (b.slow) { p.slowT = 1.5; p.slowAmt = b.slow; }
        if (b.poison) p.dots.push({ dps: dmg * b.poison / POISON_TIME, t: POISON_TIME, by: b.owner, leech: b.poisonLeech });
        this.fxAdd({ k: 'hit', x: b.x, y: b.y, i: p.id, a: Math.atan2(b.vy, b.vx), d: Math.round(dmg) });
        this.killBullet(b, p);
        this.damage(p, dmg, attacker, { lifesteal: b.lifesteal, pierceShield: blocked, bullet: b });
        this.run(b.hooks, 'onHit', { player: attacker, victim: p, bullet: b, damage: dmg, wasSlowed });
        return;
      }
    }
  }

  // ---------- shield ----------

  /** An echo is free: it costs no cooldown and does not echo again. */
  raiseShield(p, echo = false) {
    p.shieldT = Math.max(p.shieldT, p.stats.shieldTime);
    if (!echo) {
      p.shieldCd = p.stats.shieldCooldown;
      for (let i = 1; i <= p.stats.shieldEcho; i++) p.echoes.push(i * 0.9);
    }
    this.fxAdd({ k: 'shield', x: p.x, y: p.y, i: p.id });
    this.run(p.hooks, 'onShield', { player: p });
  }

  /** Count a shield raised by hand the first time it stops something. */
  shieldWorked(p) {
    if (!p.shieldIdle || p.shieldT <= 0) return;
    p.shieldIdle = false;
    p.tally.useful++;
  }

  /** Reverse the shot. Gravity is symmetric, so it retraces its arc to the shooter. */
  reflect(b, p) {
    this.shieldWorked(p);
    if (b.shieldBounces >= this.rules.maxShieldBounces) {   // no endless rallies between two shields
      b.dead = true;
      this.fxAdd({ k: 'tick', x: b.x, y: b.y, c: b.color });
      return;
    }
    b.shieldBounces++;
    const power = p.stats.reflectPower;
    const from = this.player(b.owner);
    b.vx *= -power;
    b.vy *= -power;
    b.g *= power * power;   // same path, flown faster
    b.damage *= power;
    b.owner = p.id;
    b.armed = false;
    b.color = p.color;
    b.age = 0;
    b.travelled = 0;
    this.fxAdd({ k: 'reflect', x: b.x, y: b.y, i: p.id });
    this.run(p.hooks, 'onReflect', { player: p, bullet: b, attacker: from });
  }

  // ---------- effects usable from card hooks ----------

  damage(p, amount, attacker = null, { pierceShield = false, quiet = false, lifesteal = 0, everyone = false, bullet = null } = {}) {
    if (!p.alive || this.phase !== 'fight' || !(amount > 0) || (!everyone && this.spares(attacker, p))) return 0;
    if (p.sunT > 0 || (p.shieldT > 0 && !pierceShield)) { this.shieldWorked(p); return 0; }
    const dealt = Math.min(p.hp, amount);
    if (attacker === p) p.tally.selfDamage += dealt;
    else if (attacker) attacker.tally[this.allied(attacker, p) ? 'teamDamage' : 'dealt'] += dealt;
    p.hp -= amount;
    if (attacker?.alive && this.hostile(attacker, p) && lifesteal) this.heal(attacker, dealt * lifesteal);
    if (!quiet) this.run(p.hooks, 'onHurt', { player: p, attacker, damage: dealt });
    if (p.hp > 0 || !p.alive) return dealt;
    if (p.livesLeft > 0) {
      p.livesLeft--;
      p.hp = p.stats.maxHp / 2;
      p.dots = [];
      p.shieldT = Math.max(p.shieldT, 0.6);
      this.fxAdd({ k: 'revive', x: p.x, y: p.y, i: p.id });
      this.run(p.hooks, 'onRevive', { player: p, attacker });
      return dealt;
    }
    p.hp = 0;
    p.alive = false;
    p.tally.deaths++;
    p.diedAt = this.roundTick;
    this.lastKill = { victim: p.id, killer: attacker?.id ?? null, k: this.tickNo, x: Math.round(p.x), y: Math.round(p.y) };
    this.rateKill(p, attacker, bullet);
    if (attacker?.bot && this.hostile(attacker, p) && this.random() < 0.3) this.emote(attacker, this.pickOne([0, 3, 4]));
    if (attacker === p) p.tally.suicides++;
    p.tally.quickest = Math.min(p.tally.quickest, this.roundTick * TICK);
    if (this.players.every((o) => o === p || !o.active || o.alive)) p.tally.firstOut++;
    this.fxAdd({ k: 'die', x: p.x, y: p.y, i: p.id });
    this.run(p.hooks, 'onDeath', { player: p, attacker });
    if (attacker && this.hostile(attacker, p)) this.run(attacker.hooks, 'onKill', { player: attacker, victim: p });
    return dealt;
  }

  heal(p, amount, quiet = false) {
    if (!p.alive || !(amount > 0)) return;
    p.hp = Math.min(p.stats.maxHp, p.hp + amount);
    if (!quiet) this.fxAdd({ k: 'heal', x: p.x, y: p.y, i: p.id });
  }

  /** Hurts and pushes everyone in range except `except` and, unless `everyone`, `owner` and teammates that friendly fire spares. */
  blast(x, y, radius, dmg, owner, { knock = 1, except, echo = false, everyone = false } = {}) {
    this.fxAdd({ k: 'boom', x, y, r: radius, i: owner?.id });
    this.hurtChains(dmg, x, y, radius);
    this.map.walls.forEach((w, i) => {
      if (Math.hypot(x - clamp(x, w.x, w.x + w.w), y - clamp(y, w.y, w.y + w.h)) < radius) this.hurtWall(i, dmg);
    });
    for (const b of this.barrels) if (Math.hypot(b.x - x, b.y - y) < radius + b.r) this.hurtBarrel(b, dmg > 0 ? BARREL.hp : 0, owner?.id, 0.12);
    for (const p of this.players) {
      if (!p.alive || (!everyone && (p === owner || this.spares(owner, p))) || p === except) continue;
      const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy);
      if (d > radius + p.stats.size) continue;
      if (p.shieldT > 0) { this.shieldWorked(p); continue; }
      const f = 1 - 0.6 * clamp(d / radius, 0, 1), k = knock / (1 + p.stats.poise);
      p.vx += (dx / (d || 1)) * 380 * k * f;
      p.vy += (dy / (d || 1)) * 300 * k * f - 120 * k;
      this.damage(p, dmg * f, owner, { everyone });
    }
    if (owner && !echo) this.run(owner.hooks, 'onBlast', { player: owner, x, y, radius, damage: dmg });
  }

  /** Trade places, unless either player would end up inside a wall. */
  swap(a, b) {
    if (!a?.alive || !b?.alive || a === b) return false;
    const fits = (p, at) => !this.solids.some((s) => boxHits(at.x, at.y, p.stats.size, s));
    if (!fits(a, b) || !fits(b, a)) return false;
    [a.x, a.y, b.x, b.y] = [b.x, b.y, a.x, a.y];
    a.on = b.on = -1;
    this.fxAdd({ k: 'blink', x: a.x, y: a.y, i: a.id });
    this.fxAdd({ k: 'blink', x: b.x, y: b.y, i: b.id });
    return true;
  }

  /** Move up to `distance` along `angle`, stopping at the last free spot. */
  teleport(p, angle, distance) {
    const r = p.stats.size, from = { x: p.x, y: p.y };
    for (let d = distance; d > 0; d -= 10) {
      const x = clamp(from.x + Math.cos(angle) * d, r, WORLD.w - r);
      const y = clamp(from.y + Math.sin(angle) * d, r, this.pitY - r);
      if (this.solids.some((s) => boxHits(x, y, r, s))) continue;
      p.on = -1; p.x = x; p.y = y; p.vy = Math.min(p.vy, 0);
      break;
    }
    p.blinkFrom = from;
    this.fxAdd({ k: 'blink', x: from.x, y: from.y, i: p.id });
  }

  fxAdd(e) {
    if (e.x !== undefined) e.x = Math.round(e.x);
    if (e.y !== undefined) e.y = Math.round(e.y);
    if (this.fx.length < 200) this.fx.push(e);
  }

  // ---------- views for clients ----------

  snapshot() {
    return {
      t: 'snap', k: this.tickNo, ph: this.phase, T: round1(this.phaseT),
      rt: this.roundTick, br: this.broke, ch: this.chains.map((c) => c.map((hp) => Math.ceil(hp))),
      wl: this.walls.map(Math.ceil), wb: this.smashed, bt: this.pressed,
      tu: this.turns,
      // chain health while it swings, then where the loose ball is, then nothing
      wr: this.balls.map((q) => !q ? 0 : q.gone ? [0] : q.loose ? [0, round1(q.loose.x), round1(q.loose.y)] : [Math.ceil(q.hp)]),
      bl: this.barrels.map((b) => [b.id, round1(b.x), round1(b.y), b.fuse || b.rocket ? 1 : 0]),
      sd: this.phase === 'fight' && this.pitY < WORLD.h ? 1 : 0,
      p: this.players.filter((p) => p.active).map((p) => ({
        i: p.id, x: round1(p.x), y: round1(p.y), vx: Math.round(p.vx), vy: Math.round(p.vy),
        h: round1(p.hp), a: Math.round(p.aim * 100) / 100, al: p.alive ? 1 : 0,
        s: p.shieldT > 0 ? 1 : 0, c: Math.round(p.shieldCd / p.stats.shieldCooldown * 100) / 100,
        m: p.ammo, r: p.ammo < p.stats.ammo ? Math.min(1, Math.round(p.sinceShot / p.stats.reloadTime * 100) / 100) : 1,
        on: p.on, fx: (p.dots.length ? 1 : 0) | (p.slowT > 0 ? 2 : 0) | (p.frozenT > 0 ? 4 : 0) | (p.sunT > 0 ? 8 : 0),
      })),
      b: this.bullets.map((b) => [b.id, round1(b.x), round1(b.y), Math.round(b.vx), Math.round(b.vy), Math.round(b.r), b.color]),
      // Orbiting hornets are sent as an angle and an owner so they stay glued to them.
      z: this.zones.map((z) => z.type === 'bee' ? ['bee', round1(z.angle), z.owner] : z.type === 'thruster' ? ['thruster', round1(z.angle), z.victim, z.rope ? z.owner : 0] : [z.type, Math.round(z.x), Math.round(z.y), Math.round(z.r), Math.round(z.t * 100) / 100, this.player(z.owner)?.color, z.base?.rot ? Math.round(Math.atan2(z.base.s, z.base.c) * 100) / 100 : 0]),
      fx: this.fx,
    };
  }

  /** Full-precision body for the owning client's reconciliation. */
  selfView(p) { return { q: p.ack, body: copyBody(p) }; }

  state() {
    return {
      t: 'state', phase: this.phase, round: this.roundNo, winner: this.lastWinner, winTeam: this.lastTeam,
      teams: this.teams, friendlyFire: !!this.rules.friendlyFire,
      toWin: this.rules.roundsToWin, picks: this.rules.picksPerRound, pitAfter: this.rules.suddenDeathAfter,
      map: this.map, mythics: this.mythics, intro: this.phase === 'intro' ? this.intro : null,
      replay: this.phase === 'killcam' ? this.replay : null,
      potg: this.phase === 'potg' ? this.potg : null,
      turn: this.phase === 'pick' && this.turn ? { ...this.turn, next: this.pickQueue } : null,
      report: this.phase === 'matchEnd' ? this.report : null,
      players: this.players.map((p) => ({
        id: p.id, name: p.name, bot: p.bot, team: p.team, color: p.color, face: p.face, wins: p.wins, cards: p.cards,
        picking: !!p.offers, rerolls: p.rerolls, active: p.active, stats: p.stats,
      })),
    };
  }

  pickOne(list) { return list[Math.floor(this.random() * list.length)]; }
  shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}
