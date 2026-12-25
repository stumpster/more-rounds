// Boots the real server and plays two scripted clients through join, fight and pick.
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const PORT = 38117;
const srv = spawn(process.execPath, [fileURLToPath(new URL('../server/index.js', import.meta.url))], { env: { ...process.env, PORT } });
srv.stderr.pipe(process.stderr);
await new Promise((r) => srv.stdout.on('data', (d) => String(d).includes('running') && r()));

const get = (path) => new Promise((ok, no) => http.get({ port: PORT, path }, (r) => { r.resume(); ok(r.statusCode); }).on('error', no));
const client = (name, room = '') => new Promise((ok) => {
  const ws = new WebSocket(`ws://localhost:${PORT}`), c = { ws, say: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)) };
  ws.on('open', () => c.say({ t: 'join', name, room }));
  ws.on('message', (d) => {
    const m = JSON.parse(d); c[m.t] = m;
    if (m.t === 'joined' || m.t === 'error') ok(c);
  });
});
const until = async (fn, what, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 15))) if (fn()) return;
  throw new Error(`timed out waiting for ${what}`);
};

try {
  assert.equal(await get('/'), 200);
  assert.equal(await get('/shared/physics.js'), 200);
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%5cpackage.json', '/shared/../server/index.js', '/shared/..%5cserver%5cindex.js', '/%00']) assert.equal(await get(p), 404, p);

  assert((await client('X', 'NOPE')).error, 'unknown room is refused');
  const a = await client('Ann'), b = await client('Bob', a.joined.room);
  for (const junk of ['{', 'null', '[]', '{"t":"in","s":"x"}', '{"t":"pick","i":"length"}']) b.say(junk);
  b.say({ t: 'start' });                       // not the host
  await until(() => b.state?.players.length === 2, 'both in lobby');
  assert.equal(a.state.phase, 'lobby');
  b.say({ t: 'settings', toWin: 9, picks: 5 });  // not the host either
  a.say({ t: 'settings', toWin: 3, picks: 2 });
  await until(() => b.state.toWin === 3 && b.state.picks === 2, 'settings to reach everyone');
  a.say({ t: 'start' });
  await until(() => b.state.phase === 'intro', 'intro');
  a.say({ t: 'skip' }); b.say({ t: 'skip' });
  await until(() => a.snap?.ph === 'fight', 'fight', 6000);

  // Bob hops (to clear walls) into the pit until he dies; Ann should win and Bob should pick.
  let seq = 0;
  const walk = setInterval(() => b.say({ t: 'in', s: ++seq, m: (b.snap.me.body.x < 800 ? 1 : 2) | (seq % 18 < 12 ? 4 : 0), a: 0 }), 16);
  await until(() => a.state.phase === 'pick', 'pick phase', 30000);
  clearInterval(walk);
  assert.equal(a.state.offers, null);
  assert.equal(b.state.offers.length, 3);
  assert.deepEqual(a.state.turn.offers, b.state.offers, 'Ann sees the same cards');
  a.say({ t: 'pick', i: 0 }); a.say({ t: 'reroll' }); a.say({ t: 'emote', n: 1 });   // not Ann's turn, but Ann can heckle
  await until(() => b.snap.fx.some((e) => e.k === 'emote' && e.n === 1), 'the emote');
  const before = b.state.offers.join();
  b.say({ t: 'reroll' });
  await until(() => b.state.offers.join() !== before, 'new cards');
  b.say({ t: 'pick', i: 2 });
  await until(() => a.state.turn?.chosen === 2, 'Ann to see the choice');
  await until(() => b.state.offers && b.state.turn.n === 2, 'second pick');
  b.say({ t: 'pick', i: 0 });
  await until(() => a.state.round === 2, 'round 2');
  assert.equal(a.state.players.find((p) => p.name === 'Bob').cards.length, 2);
  b.ws.close();
  await until(() => a.state.phase === 'lobby', 'lobby after Bob leaves');
  console.log('ok   two clients: join, fight, pick, leave');
} catch (e) { console.log('FAIL net', e); process.exitCode = 1; } finally { srv.kill(); process.exit(); }
