import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { TICK } from '../shared/physics.js';
import { createRegistry, loadMods } from './registry.js';
import { Game } from './game.js';
import { Reel } from './reel.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT ?? 3000);
const SNAP_EVERY = 2;          // ticks between snapshots (30 per second)
const MAX_ROOMS = 50;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

const registry = createRegistry();
await loadMods(registry, path.join(ROOT, 'mods'));
const catalog = Object.fromEntries([...registry.cards.values()].map((c) =>
  [c.id, { name: c.name, desc: c.desc, kind: c.kind, stats: c.stats, requires: c.requires }]));

// ---------- static files: only /public and /shared are reachable ----------

const server = http.createServer(async (req, res) => {
  try {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const base = url.startsWith('/shared/') ? path.join(ROOT, 'shared') : path.join(ROOT, 'public');
    const file = path.join(base, url === '/' ? 'index.html' : url.replace(/^\/shared\//, '/'));
    if (!file.startsWith(base + path.sep)) throw new Error('outside root');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
});

// ---------- rooms ----------

const rooms = new Map();
const newCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random() * 23)]).join('');

class Room {
  constructor(code) {
    this.code = code;
    this.game = new Game(registry);
    this.reel = new Reel();
    this.showing = false;       // has everyone been sent the Play of the Game?
    this.clients = new Map();   // ws -> player
  }
  get host() { return [...this.clients.values()][0]?.id; }
  broadcast(msg) {
    const s = JSON.stringify(msg);
    for (const ws of this.clients.keys()) if (ws.readyState === 1) ws.send(s);
  }
  sendState() {
    this.game.dirty = false;
    const state = { ...this.game.state(), host: this.host };
    for (const [ws, p] of this.clients) if (ws.readyState === 1) ws.send(JSON.stringify({ ...state, offers: p.offers }));
  }
  sendClip(ws) { if (this.reel.clip && ws.readyState === 1) ws.send(this.reel.clip); }
  step() {
    this.game.tick();
    const showing = this.game.phase === 'potg';
    if (showing && !this.showing) for (const ws of this.clients.keys()) this.sendClip(ws);
    this.showing = showing;
    if (this.game.dirty) this.sendState();
    if (this.game.tickNo % SNAP_EVERY) return;
    const snap = JSON.stringify(this.game.snapshot()).slice(0, -1);
    this.game.fx = [];
    this.reel.add(this.game, `${snap}}`);
    for (const [ws, p] of this.clients) {
      // Skip clients whose connection is backed up instead of piling on.
      if (ws.readyState === 1 && ws.bufferedAmount < 200000) ws.send(`${snap},"me":${JSON.stringify(this.game.selfView(p))}}`);
    }
  }
  leave(ws) {
    const p = this.clients.get(ws);
    this.clients.delete(ws);
    if (p) this.game.removePlayer(p.id);
    if (!this.clients.size) rooms.delete(this.code);
  }
}

const wss = new WebSocketServer({ server, maxPayload: 1024, perMessageDeflate: false });

wss.on('connection', (ws) => {
  let room = null, me = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error', () => {});
  ws.on('close', () => room?.leave(ws));
  const fail = (text) => ws.send(JSON.stringify({ t: 'error', text }));

  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (!room) {
      if (msg.t !== 'join') return;
      const name = String(msg.name ?? '').replace(/[\p{C}]/gu, '').trim().slice(0, 14) || 'Player';
      let code = String(msg.room ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      let target;
      if (code) {
        target = rooms.get(code);
        if (!target) return fail(`No room called ${code}. Check the code, or create a new room.`);
      } else {
        if (rooms.size >= MAX_ROOMS) return fail('This server is full. Try again in a few minutes.');
        do code = newCode(); while (rooms.has(code));
        target = new Room(code);
      }
      const p = target.game.addPlayer(name);
      if (!p) return fail(`Room ${code} is full.`);
      rooms.set(code, target);
      room = target; me = p;
      room.clients.set(ws, p);
      ws.send(JSON.stringify({ t: 'joined', id: p.id, room: code, catalog }));
      if (room.showing) room.sendClip(ws);
      room.sendState();
      return;
    }

    const g = room.game, isHost = room.host === me.id;
    switch (msg.t) {
      case 'in':
        if (Number.isSafeInteger(msg.s) && Number.isInteger(msg.m) && Number.isFinite(msg.a)) g.queueInput(me, msg.s, msg.m & 63, msg.a);
        break;
      case 'pick': g.pick(me, msg.i); break;
      case 'settings': if (isHost) g.configure({ toWin: msg.toWin, picks: msg.picks, teams: msg.teams, friendlyFire: msg.friendlyFire }); break;
      case 'team': if (isHost || msg.id === me.id) g.setTeam(g.player(msg.id), msg.team); break;
      case 'restyle': g.restyle(me); break;
      case 'skip': g.skip(me); break;
      case 'reroll': g.reroll(me); break;
      case 'emote': g.emote(me, msg.n); break;
      case 'start': if (isHost) g.start(); break;
      case 'lobby': if (isHost && g.phase === 'matchEnd') g.toLobby(); break;
      case 'addBot':
        if (isHost && g.phase === 'lobby') g.addPlayer(`Bot ${g.players.filter((p) => p.bot).length + 1}`, true);
        break;
      case 'removeBot': {
        const bot = g.players.filter((p) => p.bot).at(-1);
        if (isHost && g.phase === 'lobby' && bot) g.removePlayer(bot.id);
        break;
      }
    }
  });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 10000);

// Fixed 60 Hz, independent of how coarse the OS timer is.
let last = performance.now(), acc = 0;
setInterval(() => {
  const now = performance.now();
  acc = Math.min(acc + (now - last) / 1000, 0.25);
  last = now;
  while (acc >= TICK) {
    acc -= TICK;
    for (const room of rooms.values()) room.step();
  }
}, 4);

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Set PORT to another number.` : e);
  process.exit(1);
});
server.listen(PORT, () => {
  console.log(`\nMore Rounds is running (${registry.cards.size} cards, ${registry.maps.size} maps)\n  This computer:  http://localhost:${PORT}`);
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list) if (a.family === 'IPv4' && !a.internal) console.log(`  ${name}:  http://${a.address}:${PORT}`);
  }
});
