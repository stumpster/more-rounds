import { TICK, BTN, newBody, copyBody, stepPlayer } from '/shared/physics.js';
import { solidsAt, carry, pitAt, fansAt } from '/shared/world.js';
import { TEAMS } from '/shared/teams.js';
import { drawBlob } from './faces.js';
import { introAt, warmUp } from './intro.js';
import { draw, drawTitles, effect, clearEffects, screenToWorld } from './render.js';
import { play, unlock, toggleMute, muted } from './audio.js';
import { markFor } from './marks.js';
import { setLevel, setPlaying, setTrack, tension, toggleMusic } from './music.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;   // names and mod text are never parsed as HTML
  return n;
};
const show = (id, on) => { $(id).hidden = !on; };

const INTERP = 0.06;          // remote players are drawn this far in the past
let ws, myId, catalog = {}, state = null, offers = null;
let snaps = [], clock = null; // clock: local time minus server time
let seq = 0, pending = [], predicting = false;
let worldT = 0;               // round time, in ticks, that our own player lives at
const body = newBody(), prev = { x: 0, y: 0 }, err = { x: 0, y: 0 };

// ---------- joining ----------

$('name').value = localStorage.getItem('name') ?? '';
$('code').value = new URLSearchParams(location.search).get('room') ?? '';
if ($('code').value) { $('joinBtn').classList.add('primary'); $('create').classList.remove('primary'); }
($('name').value ? $($('code').value ? 'joinBtn' : 'create') : $('name')).focus();

$('join').addEventListener('submit', (e) => {
  e.preventDefault();
  unlock();
  // Enter in a text field submits via the first button, so trust the code field then.
  const viaEnter = document.activeElement?.tagName === 'INPUT';
  const joining = viaEnter ? !!$('code').value.trim() : e.submitter?.value === 'join';
  if (joining && !$('code').value.trim()) { $('error').textContent = 'Enter a room code to join.'; $('code').focus(); return; }
  localStorage.setItem('name', $('name').value);
  connect($('name').value, joining ? $('code').value : '');
});

function connect(name, room) {
  $('error').textContent = '';
  ws?.close();
  const sock = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  sock.onopen = () => sock.send(JSON.stringify({ t: 'join', name, room }));
  sock.onmessage = (e) => { if (sock === ws) receive(JSON.parse(e.data)); };
  sock.onclose = () => {
    if (sock !== ws) return;
    if (myId) { show('lost', true); state = null; setPlaying(false); }
    else if (!$('error').textContent) $('error').textContent = 'Could not reach the server.';
  };
}
const send = (msg) => { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); };

// ---------- server messages ----------

function receive(m) {
  if (m.t === 'error') { $('error').textContent = m.text; }
  else if (m.t === 'joined') {
    myId = m.id; catalog = m.catalog;
    setPlaying(true);
    setTimeout(warmUp, 300);
    $('roomCode').textContent = m.room;
    history.replaceState(null, '', `?room=${m.room}`);
    show('menu', false);
    document.activeElement?.blur();
  } else if (m.t === 'state') {
    const newRound = state?.round !== m.round;
    // Keep the same map object all round: worked-out platform motion is stored against it.
    if (!newRound && state.map.id === m.map.id) m.map = state.map;
    if (m.offers && m.offers.join() !== offers?.join()) offersAt = performance.now();
    state = m; offers = m.offers;
    if (newRound) { clearEffects(); snaps = []; worldT = 0; }
    refreshUI();
  } else if (m.t === 'snap') onSnap(m);
}

function onSnap(s) {
  const t = s.k * TICK, sample = performance.now() / 1000 - t;
  // Track the fastest delivery seen, drifting slowly so it can recover from clock skew.
  clock = clock === null || Math.abs(sample - clock) > 1 ? sample : Math.min(clock + 0.0004, sample);
  snaps.push({ ...s, t });
  while (snaps.length > 40) snaps.shift();
  for (const e of s.fx) { effect(e, info(e.i)); play(e); }

  const mine = s.p.find((p) => p.i === myId);
  const wasPredicting = predicting;
  predicting = !!mine?.al && (s.ph === 'fight' || s.ph === 'roundEnd');
  // Our unacknowledged inputs will run on the ticks after this snapshot, so that
  // is the time to show the map at. Ease toward it to hide network jitter.
  if (predicting) pending = pending.filter((i) => i.seq > s.me.q);
  const target = s.rt + (predicting ? pending.length : 0);
  worldT = !wasPredicting || Math.abs(target - worldT) > 12 ? target : worldT + (target - worldT) * 0.1;
  const old = { x: body.x, y: body.y };
  copyBody(s.me.body, body);
  if (!predicting) { pending = []; prev.x = body.x; prev.y = body.y; err.x = err.y = 0; }
  else {
    // Rewind to the server's answer, then replay inputs it has not seen yet.
    const st = info(myId).stats;
    pending.forEach((i, n) => stepPlayer(body, i.bits, st, solidsNow(worldT - pending.length + 1 + n), fansNow(worldT - pending.length + 1 + n), pitAt(worldT - pending.length + 1 + n, state.pitAfter)));
    const dx = body.x - old.x, dy = body.y - old.y;
    prev.x += dx; prev.y += dy;
    if (wasPredicting && Math.hypot(dx, dy) < 140) { err.x -= dx; err.y -= dy; } else err.x = err.y = 0;
  }
  if (s.ph === 'intro' && state.intro) {
    const start = performance.now() / 1000 - (state.intro.seconds * state.intro.cards.length - s.T);
    if (introStart === null || Math.abs(start - introStart) > 0.25) introStart = start;
  } else introStart = null;
  setLevel(tension(s, (id) => info(id)?.stats.maxHp));
  updateBanner(s);
}

const solidsNow = (t) => { const s = snaps.at(-1); return solidsAt(state.map, t, s?.br, s?.wb, s?.bt); };
const fansNow = (t) => fansAt(state.map, t, snaps.at(-1)?.tu);
let introStart = null, introCue = '';
/** Draw the titles and fire a sound on each cut and each freeze. */
function runIntro() {
  const t = performance.now() / 1000 - introStart, at = introAt(state.intro, t), cue = `${at.i}${at.frozen}`;
  if (cue !== introCue) play({ k: at.frozen ? 'freezeframe' : 'whoosh' });
  introCue = cue;
  drawTitles(state.intro, state.players, t);
}

const info = (id) => state?.players.find((p) => p.id === id);

// ---------- input ----------

const keys = new Set(), mouse = { px: innerWidth / 2, py: innerHeight / 2, left: false, right: false };
const KEYMAP = { KeyA: BTN.LEFT, ArrowLeft: BTN.LEFT, KeyD: BTN.RIGHT, ArrowRight: BTN.RIGHT, KeyW: BTN.JUMP, Space: BTN.JUMP, ArrowUp: BTN.JUMP, KeyS: BTN.DOWN, ArrowDown: BTN.DOWN };
// A press shorter than one tick must still count, so presses latch until read.
let latched = 0;
const inGame = () => state && ['countdown', 'fight', 'roundEnd'].includes(state.phase);

addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'KeyM' && !e.repeat) toggleMute();
  if (e.code === 'KeyN' && !e.repeat) toggleMusic(muted);
  if (offers && /^Digit[1-9]$/.test(e.code)) choose(Number(e.code.slice(5)) - 1);
  if (state?.phase === 'intro' && e.code === 'Space') { e.preventDefault(); if (!e.repeat) send({ t: 'skip' }); return; }
  if (KEYMAP[e.code] && inGame()) { e.preventDefault(); keys.add(e.code); if (!e.repeat) latched |= KEYMAP[e.code]; }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('mousemove', (e) => { mouse.px = e.clientX; mouse.py = e.clientY; });
addEventListener('mousedown', (e) => {
  unlock();
  if (!inGame()) return;
  if (e.button === 0) { mouse.left = true; latched |= BTN.FIRE; }
  if (e.button === 2) { mouse.right = true; latched |= BTN.SHIELD; }
});
addEventListener('mouseup', (e) => { if (e.button === 0) mouse.left = false; if (e.button === 2) mouse.right = false; });
addEventListener('contextmenu', (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
addEventListener('blur', () => { keys.clear(); mouse.left = mouse.right = false; });

function readInput() {
  let bits = latched;
  latched = 0;
  for (const k of keys) bits |= KEYMAP[k];
  if (mouse.left) bits |= BTN.FIRE;
  if (mouse.right) bits |= BTN.SHIELD;
  return bits;
}

const aimAngle = () => {
  const m = screenToWorld(mouse.px, mouse.py);
  return Math.atan2(m.y - body.y, m.x - body.x);
};

function step() {
  prev.x = body.x; prev.y = body.y;
  if (state?.phase === 'fight' || state?.phase === 'roundEnd') worldT++;
  if (!predicting) { latched = 0; return; }
  const bits = readInput();
  seq++;
  send({ t: 'in', s: seq, m: bits, a: Math.round(aimAngle() * 1000) / 1000 });
  pending.push({ seq, bits });
  if (pending.length > 120) pending.shift();
  stepPlayer(body, bits, info(myId).stats, solidsNow(worldT), fansNow(worldT), pitAt(worldT, state.pitAfter));
}

// ---------- frame loop ----------

const lerp = (a, b, f) => a + (b - a) * f;

function buildScene(alpha) {
  const scene = { map: state?.map, players: [], bullets: [], meId: myId, mouse: screenToWorld(mouse.px, mouse.py), playing: inGame() };
  if (!state || !snaps.length || state.phase === 'lobby') { if (state?.phase === 'lobby') scene.map = null; return scene; }
  const now = performance.now() / 1000 - clock, t = now - INTERP;
  let i = snaps.length - 1;
  while (i > 0 && snaps[i].t > t) i--;
  const a = snaps[i], b = snaps[i + 1] ?? a;
  const f = b === a ? 0 : Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
  const latest = snaps.at(-1);
  const time = Math.max(0, worldT - 1 + alpha);
  Object.assign(scene, { time, pitY: pitAt(time, state.pitAfter), solids: solidsNow(time), chains: latest.ch });
  const past = solidsNow(lerp(a.rt, b.rt, f));

  for (const q of b.p) {
    const inf = info(q.i);
    if (!inf) continue;
    const o = a.p.find((p) => p.i === q.i) ?? q;
    const jump = Math.hypot(q.x - o.x, q.y - o.y) > 160;
    const p = { ...q, info: inf, ally: q.i !== myId && inf.team > 0 && inf.team === info(myId)?.team, x: jump ? q.x : lerp(o.x, q.x, f), y: jump ? q.y : lerp(o.y, q.y, f) };
    // Others are drawn slightly in the past; keep them glued to what they stand on.
    if (q.on >= 0 && o.on === q.on && past[q.on]?.dyn) {
      Object.assign(p, carry(p, past[q.on], scene.solids[q.on]));
    }
    if (q.i === myId) {
      Object.assign(p, latest.p.find((l) => l.i === myId));   // own status without the delay
      p.x = lerp(prev.x, body.x, alpha) + err.x;
      p.y = lerp(prev.y, body.y, alpha) + err.y;
      p.vx = body.vx; p.vy = body.vy;
      if (predicting) p.a = aimAngle();
    }
    scene.players.push(p);
  }
  // Bullets fly on rails between snapshots, so show them in the present. That
  // makes shield timing match what you see.
  const ahead = Math.min(0.1, Math.max(0, now - latest.t));
  scene.zones = latest.z;
  Object.assign(scene, { walls: latest.wl, pressed: latest.bt, turns: latest.tu });
  scene.balls = b.wr.map((q, i) => (q.length === 3 && a.wr[i].length === 3 ? [0, lerp(a.wr[i][1], q[1], f), lerp(a.wr[i][2], q[2], f)] : q));
  scene.barrels = b.bl.map(([id, x, y, lit]) => {
    const o = a.bl.find((q) => q[0] === id);
    return { x: o ? lerp(o[1], x, f) : x, y: o ? lerp(o[2], y, f) : y, lit };
  });
  for (const [id, x, y, vx, vy, r, color] of latest.b) scene.bullets.push({ id, x: x + vx * ahead, y: y + vy * ahead, vx, vy, r, color });
  return scene;
}

let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;
  while (acc >= TICK) { acc -= TICK; step(); }
  const decay = Math.exp(-dt * 14);
  err.x *= decay; err.y *= decay;
  if (state?.phase === 'intro' && introStart !== null) runIntro();
  else draw(buildScene(acc / TICK), dt);
  if (state?.phase === 'pick') updatePickTimer();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- interface ----------

$('start').onclick = () => send({ t: 'start' });
$('toLobby').onclick = () => send({ t: 'lobby' });
$('addBot').onclick = () => send({ t: 'addBot' });
$('removeBot').onclick = () => send({ t: 'removeBot' });
const sendSettings = () => send({ t: 'settings', toWin: Number($('toWin').value), picks: Number($('picksPer').value), teams: Number($('teams').value), friendlyFire: $('friendlyFire').checked });
$('toWin').onchange = $('picksPer').onchange = $('teams').onchange = $('friendlyFire').onchange = sendSettings;
function showSetting(id, value, max, editable) {
  const box = $(id), top = Math.max(max, value);
  if (box.options.length !== top) box.replaceChildren(...Array.from({ length: top }, (_, i) => new Option(i + 1, i + 1)));
  box.value = value;
  box.disabled = !editable;
}
$('copy').onclick = async () => {
  let done = false;
  try { await navigator.clipboard.writeText(location.href); done = true; } catch {
    // Clipboard API needs https or localhost; fall back for LAN addresses.
    const t = document.body.appendChild(el('textarea')); t.value = location.href; t.select();
    done = document.execCommand('copy'); t.remove();
  }
  $('copy').textContent = done ? 'Copied' : 'Copy the address bar instead';
  setTimeout(() => { $('copy').textContent = 'Copy invite link'; }, 1600);
};

let offersAt = 0;   // when the current cards appeared
function choose(i) {
  // With several picks in a row, a double click must not take a card from the next set.
  if (!offers?.[i] || performance.now() - offersAt < 350) return;
  send({ t: 'pick', i });
  offers = null;
}

/** Who took the last round or the match: { name, color }, or null for a draw. */
function winningSide() {
  const team = TEAMS[state?.winTeam - 1];
  return team ? { name: `${team.name} team`, color: team.color } : info(state?.winner);
}
const sideCount = (players) => new Set(players.map((p) => p.team ? `t${p.team}` : p.id)).size;

// key, label, format, and which end of the scale is the shameful one
const SHAME = [
  ['accuracy', 'Accuracy', (v) => `${v}%`, 'low'], ['dealt', 'Damage dealt', String, 'low'],
  ['selfDamage', 'Damage to self', String, 'high'], ['pits', 'Falls in the pit', String, 'high'],
  ['wasted', 'Wasted shields', String, 'high'], ['quickest', 'Fastest exit', (v) => `${v}s`, 'low'],
];
function showResults(isHost) {
  const winner = winningSide(), report = state.report ?? [];
  $('resultTitle').textContent = `${winner?.name ?? 'Nobody'} wins the match`;
  $('resultTitle').style.color = winner?.color ?? '';
  // Only call out a worst when somebody did better.
  const worst = (key, end) => {
    const all = report.map((r) => r.stats[key]).filter((v) => v !== null);
    const lo = Math.min(...all), hi = Math.max(...all);
    return lo === hi ? null : end === 'low' ? lo : hi;
  };
  $('roasts').replaceChildren(...report.flatMap((r) => {
    const p = info(r.id);
    if (!p) return [];   // left already
    const box = el('div', 'roast'), face = el('canvas'), c = face.getContext('2d'), who = el('div'), name = el('span', 'name', `${p.name} `), dl = el('dl');
    box.style.setProperty('--c', p.color);
    face.width = face.height = 128;
    c.translate(64, 60);
    drawBlob(c, 52, p.color, p.face, 0.15, { gun: false });
    name.append(el('small', '', `${r.wins} ${r.wins === 1 ? 'win' : 'wins'}`));
    who.append(name, el('b', '', r.title));
    for (const [key, label, format, end] of SHAME) {
      const v = r.stats[key], row = el('div', v !== null && v === worst(key, end) ? 'worst' : '');
      row.append(el('dt', '', label), el('dd', '', v === null ? '-' : format(v)));
      dl.append(row);
    }
    box.append(face, who, el('p', '', r.line), dl);
    return [box];
  }));
  show('toLobby', isHost);
  $('resultNote').textContent = isHost ? '' : `Waiting for ${info(state.host)?.name ?? 'the host'} to return to the lobby.`;
}

const mythicOf = (id) => catalog[state.mythics.find((m) => m.player === id)?.card];

function refreshUI() {
  const { phase, players, host } = state;
  const isHost = host === myId;
  show('lobby', phase === 'lobby');
  show('hud', !['lobby', 'intro', 'matchEnd'].includes(phase));
  show('results', phase === 'matchEnd');
  if (phase === 'matchEnd') showResults(isHost);
  show('skip', phase === 'intro');
  if (state.intro) {
    const humans = players.filter((p) => !p.bot).length, votes = state.intro.skips.length;
    $('skip').textContent = !state.intro.skips.includes(myId) ? 'Press Space to skip' : `Waiting for others to skip (${votes} of ${humans})`;
  }
  setTrack(state.round);
  show('picks', phase === 'pick');
  document.body.style.cursor = inGame() ? 'none' : '';

  if (phase === 'lobby') {
    $('banner').replaceChildren();
    const focused = document.activeElement?.dataset?.team;
    $('roster').replaceChildren(...players.map((p) => {
      const li = el('li'), dot = el('canvas', 'portrait'), c = dot.getContext('2d');
      dot.width = dot.height = 76;
      c.translate(38, 36);
      drawBlob(c, 31, p.color, p.face, 0.15, { gun: false });
      const tags = [p.id === myId && 'you', p.id === host && 'host'].filter(Boolean).join(', ');
      li.append(dot, el('span', '', p.name), el('small', '', tags));
      if (p.team) {
        const b = el('button', 'team', TEAMS[p.team - 1].name);
        b.style.setProperty('--c', TEAMS[p.team - 1].color);
        b.disabled = !isHost && p.id !== myId;
        b.title = b.disabled ? '' : 'Click to change team';
        b.setAttribute('aria-label', `${p.name}: ${TEAMS[p.team - 1].name} team${b.disabled ? '' : '. Change team'}`);
        b.dataset.team = p.id;
        b.onclick = () => send({ t: 'team', id: p.id, team: p.team % state.teams + 1 });
        li.append(b);
      }
      return li;
    }));
    if (focused) document.querySelector(`#roster [data-team="${focused}"]`)?.focus();
    $('teams').value = state.teams;
    $('friendlyFire').checked = state.friendlyFire;
    $('teams').disabled = $('friendlyFire').disabled = !isHost;
    $('ffNote').textContent = `Your shots ${state.friendlyFire ? 'can' : 'cannot'} hurt you${state.teams ? ' or your team' : ''}`;
    showSetting('toWin', state.toWin, 15, isHost);
    showSetting('picksPer', state.picks, 5, isHost);
    show('hostControls', isHost);
    $('start').disabled = sideCount(players) < 2;
    $('removeBot').disabled = !players.some((p) => p.bot);
    $('lobbyNote').textContent = !isHost ? 'Waiting for the host to start.' : players.length < 2 ? 'Invite a friend or add a bot to start.'
      : sideCount(players) < 2 ? 'Put players on at least two teams to start.' : '';
    return;
  }

  $('hud').replaceChildren(...[...players].sort((a, b) => a.team - b.team).map((p) => {
    const box = el('div', 'who'), name = el('div', 'name', p.name), pips = el('span', 'pips');
    box.dataset.id = p.id;
    box.style.setProperty('--c', p.color);
    if (state.toWin > 7) pips.append(el('span', 'score', `${p.wins}/${state.toWin}`));
    else for (let i = 0; i < state.toWin; i++) pips.append(el('i', i < p.wins ? 'on' : ''));
    name.append(pips);
    const counts = new Map();
    for (const id of p.cards) counts.set(id, (counts.get(id) ?? 0) + 1);
    const owned = el('div', 'owned');
    [...counts].forEach(([id, n], i) => owned.append(i ? ', ' : '',
      el('span', catalog[id]?.rarity === 'mythic' ? 'mythic-name' : '', (catalog[id]?.name ?? id) + (n > 1 ? ` x${n}` : ''))));
    box.append(name, owned);
    return box;
  }));

  if (phase === 'pick') {
    const me = info(myId);
    const waiting = players.filter((p) => p.picking).map((p) => p.name);
    $('pickTitle').textContent = me.picking ? (state.picks > 1 ? `You lost the round. Take upgrade ${state.picks - me.picksLeft + 1} of ${state.picks}.` : 'You lost the round. Take an upgrade.')
      : state.winner === myId ? 'You won the round'
        : state.winTeam && me.team === state.winTeam ? 'Your team won the round'
        : mythicOf(myId) ? `Mythic unlocked: ${mythicOf(myId).name}` : 'Upgrade taken';
    $('pickNote').dataset.text = me.picking ? '' : `Waiting for ${waiting.join(', ')}`;
    $('cards').replaceChildren(...(offers ?? []).map((id, i) => {
      const c = catalog[id], b = el('button', `card ${c.rarity}`), top = el('span', 'rarity', c.rarity[0].toUpperCase() + c.rarity.slice(1)), ul = el('ul');
      top.append(el('span', '', `Press ${i + 1}`));
      for (const s of c.stats) ul.append(el('li', s[0] === '-' ? 'down' : 'up', s));
      b.append(top, el('b', '', c.name), el('span', 'desc', c.desc));
      if (c.requires.length) b.append(el('span', 'needs', c.requires.map((r) => catalog[r]?.name ?? r).join(' + ')));
      const mark = markFor(id, me.cards, catalog);
      if (mark) {
        const names = mark.partners.map((r) => catalog[r]?.name ?? r).join(', ');
        const text = !mark.ready ? (mark.mythic ? 'Mythic piece' : 'Combo piece')
          : mark.mythic ? `Unlocks a mythic with ${names}` : `Combos with ${names}`;
        b.append(el('span', `builds${mark.mythic ? ' mythic-name' : ''}${mark.ready ? ' ready' : ''}`, text));
        if (mark.ready) b.classList.add(mark.mythic ? 'mythic-ready' : 'combo-ready');
      }
      b.append(ul);
      b.onclick = () => choose(i);
      return b;
    }));
  }
}

function updatePickTimer() {
  const s = snaps.at(-1);
  if (!s) return;
  const text = $('pickNote').dataset.text, left = `${Math.ceil(s.T)}s left`;
  $('pickNote').textContent = text ? `${text}. ${left}` : left;
}

let bannerKey = '';
function updateBanner(s) {
  for (const p of s.p) document.querySelector(`#hud [data-id="${p.i}"]`)?.classList.toggle('out', !p.al);
  let main = '', sub = '', color = '#fff';
  const w = winningSide(), me = s.p.find((p) => p.i === myId);
  if (s.ph === 'countdown') { main = `Round ${state.round}`; sub = me ? state.map.name : 'You join next round';
    const [m, ...more] = state.mythics;
    if (m && catalog[m.card]) {
      main = `${info(m.player)?.name ?? 'Someone'} unlocked ${catalog[m.card].name}`;
      sub = more.length ? `Also unlocked: ${more.map((o) => `${catalog[o.card]?.name} (${info(o.player)?.name})`).join(', ')}` : catalog[m.card].desc;
      color = '#ffcf5c';
    }
  }
  else if (s.ph === 'roundEnd') { main = w ? `${w.name} takes the round` : 'Draw'; color = w?.color ?? '#fff'; if (!w) sub = 'Everyone upgrades'; }
  else if (s.sd) sub = 'The pit is rising. Get to high ground!';
  else if (s.ph === 'fight' && !me) sub = 'Watching. You join next round.';
  const key = main + sub;
  if (key === bannerKey) return;
  bannerKey = key;
  $('banner').style.color = color;
  $('banner').replaceChildren(main, ...(sub ? [el('small', '', sub)] : []));
}
