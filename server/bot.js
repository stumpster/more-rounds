import { BTN, WORLD } from '../shared/physics.js';

/** Low-arc launch angle that lands on (dx, dy), or null if out of range. */
export function aimArc(dx, dy, v, g) {
  if (g < 1) return Math.atan2(dy, dx);
  const ax = Math.abs(dx) || 0.001, up = -dy;
  const disc = v ** 4 - g * (g * ax * ax + 2 * up * v * v);
  if (disc < 0) return null;
  const a = Math.atan((v * v - Math.sqrt(disc)) / (g * ax));
  return dx >= 0 ? -a : Math.PI + a;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const levelEnough = (s) => !s.rot || Math.abs(s.s) < 0.5;

/** Index of the platform under (x, y), or -1 over the pit. */
function platformUnder(game, x, y) {
  let best = -1;
  game.solids.forEach((s, i) => {
    if (s.gone || !levelEnough(s) || x < s.x - 6 || x > s.x + s.w + 6 || s.y < y - 8 || s.y > game.pitY) return;
    if (best < 0 || s.y < game.solids[best].y) best = i;
  });
  return best;
}

/** Can a bot standing on `a` get onto `b` in one jump or drop? */
function canReach(game, a, b, st) {
  const height = st.jumpSpeed ** 2 / (4000 * st.gravityScale) * (1 + 0.7 * (st.jumps - 1)) * 0.85;
  const rise = a.y - b.y;
  // An updraft between the two does the hard part.
  const lo = Math.min(a.x + a.w, b.x + b.w), hi = Math.max(a.x, b.x);
  if (hi > lo && hi - lo < 420 && rise < 350 && game.fans.some((f) => f.blow[1] < -300 && f.x < hi && f.x + f.w > lo && f.y < b.y)) return true;
  if (rise > height) return false;
  const gap = Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w));
  if (gap > st.moveSpeed * (0.52 + 0.2 * (st.jumps - 1)) + Math.min(160, Math.max(0, -rise) * 0.4)) return false;
  // Platforms are solid from below, so there must be somewhere to stand outside b's edge.
  return rise < 20 || gap > 0 || a.x < b.x - st.size || a.x + a.w > b.x + b.w + st.size;
}

/** First platform on the shortest route from one platform to another. */
function nextHop(game, from, to, st) {
  if (from === to) return -1;
  const open = game.solids.map((s) => !s.gone && levelEnough(s) && s.y < game.pitY - 20);
  const came = new Map([[from, -1]]), queue = [from];
  while (queue.length) {
    const i = queue.shift();
    if (i === to) {
      let k = i;
      while (came.get(k) !== from) k = came.get(k);
      return k;
    }
    game.solids.forEach((s, j) => {
      if (open[j] && !came.has(j) && canReach(game, game.solids[i], s, st)) { came.set(j, i); queue.push(j); }
    });
  }
  return -1;
}

export function botInput(game, p) {
  const m = p.botThink, rnd = game.random, s = p.stats, r = s.size;
  const foe = game.players.filter((o) => o.alive && game.hostile(p, o))
    .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
  if (!foe) return { bits: 0, aim: p.aim };
  const gap = Math.abs(foe.x - p.x), toward = Math.sign(foe.x - p.x) || 1;
  const dist = Math.hypot(foe.x - p.x, foe.y - p.y);
  const reach = s.range ? s.range + r : Infinity;
  const close = Math.min(210, reach * 0.55);      // how near the bot wants to be
  const grounded = p.on >= 0;
  if (grounded) m.home = p.on;

  // A few times a second: pick a route, and small human-like errors.
  if (!(m.next > game.tickNo) || m.round !== game.roundNo) {
    if (m.round !== game.roundNo) m.home = p.on;
    m.round = game.roundNo;
    m.next = game.tickNo + 10 + Math.floor(rnd() * 14);
    m.error = (rnd() - 0.5) * 0.32;
    m.trigger = rnd() < 0.6;
    m.hop = rnd() < 0.3;
    m.weave = [-1, 1, 1][Math.floor(rnd() * 3)];
    const here = grounded ? p.on : platformUnder(game, p.x, p.y);
    if (here >= 0) {
      let goal = platformUnder(game, foe.x, foe.y);
      if (game.solids[here].y > game.pitY - 170) {   // the pit is coming: climb first, fight later
        game.solids.forEach((q, i) => { if (!q.gone && levelEnough(q) && (goal < 0 || q.y < game.solids[goal].y) && nextHop(game, here, i, s) >= 0) goal = i; });
      }
      m.hopTo = goal >= 0 && goal !== here ? nextHop(game, here, goal, s) : -1;
    }
  }

  let dir = 0, jump = false;
  const target = m.hopTo >= 0 ? game.solids[m.hopTo] : null;
  const under = platformUnder(game, p.x, p.y);
  if (target && !target.gone && p.on !== m.hopTo) {
    const floor = game.solids[grounded ? p.on : m.home] ?? target;
    const inside = clamp(p.x, target.x + r + 6, Math.max(target.x + r + 6, target.x + target.w - r - 6));
    const above = p.y + r < target.y + 6;
    // In the air what counts is our own height: from below, always go around the edge.
    if (grounded ? floor.y - target.y > 20 : !above) {
      // Going up: get beside its edge, jump, and move in once over the top.
      const left = target.x - r - 8, right = target.x + target.w + r + 8;
      const okLeft = floor.x < left + r, okRight = floor.x + floor.w > right - r;
      const edge = !grounded || (okLeft && okRight) ? (Math.abs(p.x - left) < Math.abs(p.x - right) ? left : right)
        : floor.x + floor.w / 2 < target.x + target.w / 2 ? left : right;
      const launch = clamp(edge, floor.x + 4, floor.x + floor.w - 4);
      const aimX = above ? inside : grounded ? launch : edge;
      dir = Math.abs(aimX - p.x) < 7 ? 0 : Math.sign(aimX - p.x);
      jump = grounded ? Math.abs(p.x - launch) < 24 : true;
    } else {
      dir = Math.abs(inside - p.x) < 7 ? toward : Math.sign(inside - p.x);
      // Jump a gap from the very edge; simply step off when it is right below.
      const edge = dir > 0 ? floor.x + floor.w - p.x : p.x - floor.x;
      const across = p.x < target.x - 20 || p.x > target.x + target.w + 20;
      jump = grounded ? across && edge < 26 : across;
    }
  } else {
    // Same platform, or no route: close in and stay in their face.
    dir = gap > close ? toward : m.weave * toward;
    jump = m.hop || (foe.y < p.y - 90 && gap < 260);
    if (grounded && platformUnder(game, p.x + dir * (r + 26), p.y) < 0) {
      if (gap > close) jump = true;                          // leap after them
      if (platformUnder(game, p.x + dir * 230, p.y - 100) < 0) { dir = -dir; jump = false; }
    }
  }

  // Over the pit with nothing below: make for the nearest platform.
  if (!grounded && under < 0) {
    let best = null;
    for (const q of game.solids) {
      if (q.gone || q.y > game.pitY) continue;
      const d = Math.abs(clamp(p.x, q.x, q.x + q.w) - p.x) + Math.max(0, p.y - q.y) * 0.8;
      if (!best || d < best.d) best = { d, x: clamp(p.x, q.x + 20, q.x + q.w - 20) };
    }
    if (best && !target) dir = Math.sign(best.x - p.x);
    jump = true;
  }

  // Hop over hazards in the way, but stop short of a long bed of spikes.
  for (const h of game.map.hazards) {
    if (!h.damage) continue;
    const at = game.hazardPos(h, 8);
    if (!at) continue;
    const x = h.r ? at.x : clamp(p.x, h.x, h.x + h.w);
    if (Math.hypot(x - p.x, at.y - p.y) > (h.r ?? 0) + r + 50) continue;
    if (grounded && h.w > 150 && x !== p.x && dir === Math.sign(x - p.x)) dir = 0;
    else jump = true;
  }

  let bits = 0;
  if (dir < 0) bits |= BTN.LEFT;
  if (dir > 0) bits |= BTN.RIGHT;
  if (!grounded && p.y < 170) jump = false;   // mind the roof
  // Hold a jump while rising. Falling, press again only if it can do something
  // now, or the press would be saved up and fire on landing.
  const midair = p.airJumps > 0 || p.wallT > 0;
  if (jump && (grounded ? !p.jumpHeld : p.vy < 0 || (midair && !p.jumpHeld))) bits |= BTN.JUMP;

  const flight = dist / s.bulletSpeed;
  const angle = aimArc(foe.x + foe.vx * flight * 0.6 - p.x, foe.y - p.y, s.bulletSpeed, s.bulletGravity);
  let aim = (angle ?? Math.atan2(-1, toward)) + m.error;
  if (angle !== null && m.trigger && dist < reach + foe.stats.size) bits |= BTN.FIRE;

  // Hold fire while a teammate is in the way.
  if (game.rules.friendlyFire && game.players.some((o) => {
    if (o === p || !o.alive || !game.allied(p, o)) return false;
    const dx = o.x - p.x, dy = o.y - p.y, along = dx * Math.cos(aim) + dy * Math.sin(aim);
    return along > 0 && along < dist && Math.abs(dy * Math.cos(aim) - dx * Math.sin(aim)) < o.stats.size + 14;
  })) bits &= ~BTN.FIRE;

  // Shoot a barrel if it would catch them and not us, or a breakable wall that is in the way.
  const barrel = game.barrels.find((b) => Math.hypot(b.x - foe.x, b.y - foe.y) < 125 && Math.hypot(b.x - p.x, b.y - p.y) > 200);
  const wall = game.map.walls.find((w, i) => game.walls[i] > 0 && p.y + r > w.y && p.y - r < w.y + w.h &&
    (toward > 0 ? w.x >= p.x && w.x - p.x < r + 40 && foe.x > w.x : w.x + w.w <= p.x && p.x - w.x - w.w < r + 40 && foe.x < w.x));
  if (wall) { aim = toward > 0 ? 0 : Math.PI; bits |= BTN.FIRE; }
  else if (barrel) {
    const line = aimArc(barrel.x - p.x, barrel.y - p.y, s.bulletSpeed, s.bulletGravity);
    if (line !== null) aim = line + m.error * 0.5;
  }

  const danger = p.y > game.pitY - 20 && p.vy > 0 || game.bullets.some((b) => {
    if (b.owner === p.id && (!b.armed || b.ownerSafe || !game.rules.friendlyFire)) return false;
    if (game.spares(game.player(b.owner), p)) return false;
    const dx = p.x - b.x, dy = p.y - b.y;
    return Math.hypot(dx, dy) < 150 && dx * b.vx + dy * b.vy > 0;
  });
  if (danger && !m.sawDanger) m.block = rnd() < 0.55;
  m.sawDanger = danger;
  if (danger && m.block) bits |= BTN.SHIELD;
  return { bits, aim };
}
