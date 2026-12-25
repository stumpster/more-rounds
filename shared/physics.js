// Player movement. Runs on the server AND in the browser (for prediction), so it
// must stay deterministic: no randomness, no clocks, no server-only state.

export const TICK = 1 / 60;
export const WORLD = { w: 1600, h: 900 };
export const BTN = { LEFT: 1, RIGHT: 2, JUMP: 4, DOWN: 8, FIRE: 16, SHIELD: 32 };

const GRAVITY = 2000;
const COYOTE = 0.09;
const JUMP_BUFFER = 0.1;
const MAX_FALL = 1400;
const WALL_SLIDE = 170;
const GLIDE_FALL = 130;
const PIT_BOUNCE = 1250;
const ROOF_BOUNCE = 750;
const LAUNCH = 600;          // platforms rising faster than this throw you
const EPS = 0.001;

/** Every field stepPlayer reads or writes. The server sends exactly this for reconciliation. */
export function newBody(x = 0, y = 0) {
  return {
    x, y, vx: 0, vy: 0,
    coyote: 0, wallT: 0, wallDir: 0, airJumps: 0,
    jumpBuf: 0, jumpHeld: false, rising: false,
    slowT: 0, slowAmt: 0, frozenT: 0, flyT: 0, fell: false, bonked: false,
    iceT: 0, floatT: 0, pushT: 0, pushX: 0, pushY: 0,   // sliding, weightless, or driven at a velocity
    on: -1, onX: 0, onY: 0,      // solid underfoot, and where it was when we last looked
                                 // (on a hanging platform: where we are, in its own frame)
    crushed: false,
  };
}

export const copyBody = (from, to = {}) => {
  for (const k in BODY_TEMPLATE) to[k] = from[k];
  return to;
};
const BODY_TEMPLATE = newBody();

export const toLocal = (s, x, y) => {
  const dx = x - s.cx, dy = y - s.cy;
  return { x: dx * s.c + dy * s.s, y: -dx * s.s + dy * s.c };
};
export const toWorld = (s, l) => ({ x: s.cx + l.x * s.c - l.y * s.s, y: s.cy + l.x * s.s + l.y * s.c });

/** Circle against a tilted platform: the way out ({nx, ny, depth}), or null. */
export function tiltContact(x, y, r, s) {
  const l = toLocal(s, x, y);
  const qx = Math.min(s.hw, Math.max(-s.hw, l.x)), qy = Math.min(s.hh, Math.max(-s.hh, l.y));
  let nx = l.x - qx, ny = l.y - qy, depth;
  const d = Math.sqrt(nx * nx + ny * ny);
  if (d > 0) {
    if (d >= r - EPS) return null;
    nx /= d; ny /= d; depth = r - d;
  } else {   // centre is inside: leave through the nearest face
    const px = s.hw - Math.abs(l.x), py = s.hh - Math.abs(l.y);
    nx = px < py ? Math.sign(l.x) || 1 : 0;
    ny = px < py ? 0 : Math.sign(l.y) || -1;
    depth = Math.min(px, py) + r;
  }
  return { nx: nx * s.c - ny * s.s, ny: nx * s.s + ny * s.c, depth };
}

/** Players are boxes against level ground and circles against tilted platforms. */
export const boxHits = (x, y, r, s) => s.rot ? !!tiltContact(x, y, r, s) :
  x + r > s.x + EPS && x - r < s.x + s.w - EPS && y + r > s.y + EPS && y - r < s.y + s.h - EPS;

const approach = (v, target, step) =>
  v < target ? Math.min(v + step, target) : Math.max(v - step, target);

function stand(p, st, solids, i) {
  p.on = i;
  p.onX = solids[i].x;
  p.onY = solids[i].y;
  p.coyote = COYOTE;
  p.airJumps = st.jumps - 1;
}

/** Follow the platform underfoot. Works off its last seen position, so it does
 *  not matter how many steps this player takes per server tick. */
function ride(p, r, solids) {
  const s = p.on >= 0 ? solids[p.on] : null;
  if (!s?.dyn || s.gone) return null;
  let mx = s.x - p.onX, my = s.y - p.onY;
  if (s.body) {
    const at = toWorld(s, { x: p.onX, y: p.onY });
    mx = at.x - p.x;
    my = at.y - p.y;
  }
  for (const [axis, size, d] of [['x', 'w', mx], ['y', 'h', my]]) {
    if (!d) continue;
    p[axis] += d;
    for (const o of solids) {
      if (o !== s && !o.rot && boxHits(p.x, p.y, r, o)) p[axis] = d > 0 ? o[axis] - r : o[axis] + o[size] + r;
    }
  }
  p.onX = s.x;
  p.onY = s.y;
  if (!s.body && s.vy < -LAUNCH) { p.vy = s.vy * 0.9; p.on = -1; p.coyote = 0.05; }
  return s;
}

/** Take on a tilted platform's motion at the point we touch it. */
function slideOn(p, s, n) {
  const rx = p.x - s.cx, ry = p.y - s.cy;
  const into = (p.vx - s.vx + s.spin * ry) * n.nx + (p.vy - s.vy - s.spin * rx) * n.ny;
  if (into < 0) { p.vx -= into * n.nx; p.vy -= into * n.ny; }
}

/** Get out of the way of anything that moved into us, by the shortest free route. */
function shove(p, st, solids) {
  const r = st.size;
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (!s.dyn || !boxHits(p.x, p.y, r, s)) continue;
    if (s.rot) {
      const n = tiltContact(p.x, p.y, r, s), l = toLocal(s, p.x, p.y);
      const ways = [{ x: p.x + n.nx * n.depth, y: p.y + n.ny * n.depth },
        ...[[-s.hw - r, l.y], [s.hw + r, l.y], [l.x, -s.hh - r], [l.x, s.hh + r]].map(([x, y]) => toWorld(s, { x, y }))]
        .map((e) => ({ ...e, cost: Math.sqrt((e.x - p.x) ** 2 + (e.y - p.y) ** 2) }));
      ways.sort((a, b) => a.cost - b.cost);
      const k = ways.findIndex((e) => e.x >= r && e.x <= WORLD.w - r && !solids.some((o) => boxHits(e.x, e.y, r, o)));
      if (k < 0 || (k > 0 && ways[k].cost > r * 0.8)) p.crushed = true;
      if (k >= 0) { p.x = ways[k].x; p.y = ways[k].y; }
      slideOn(p, s, n);
      continue;
    }
    const exits = [
      { x: s.x - r, y: p.y, dx: -1, dy: 0 }, { x: s.x + s.w + r, y: p.y, dx: 1, dy: 0 },
      { x: p.x, y: s.y - r, dx: 0, dy: -1 }, { x: p.x, y: s.y + s.h + r, dx: 0, dy: 1 },
    ].map((e) => ({ ...e, cost: Math.abs(e.x - p.x) + Math.abs(e.y - p.y) })).sort((a, b) => a.cost - b.cost);
    const n = exits.findIndex((e) => e.x >= r && e.x <= WORLD.w - r && !solids.some((o) => boxHits(e.x, e.y, r, o)));
    if (n < 0) { p.crushed = true; continue; }
    const e = exits[n];
    if (n > 0 && e.cost > r * 0.8) p.crushed = true;   // pinned against something
    p.x = e.x;
    p.y = e.y;
    if (e.dx) p.vx = e.dx > 0 ? Math.max(p.vx, s.vx) : Math.min(p.vx, s.vx);
    else if (e.dy > 0) p.vy = Math.max(p.vy, s.vy);
    else {
      p.vy = Math.min(p.vy, s.vy);
      if (s.vy >= -LAUNCH) stand(p, st, solids, i);
    }
  }
}

/** `solids` comes from solidsAt() in world.js; `fans` are the map's wind zones,
 *  `pitY` the surface of the pit. */
export function stepPlayer(p, bits, st, solids, fans = [], pitY = WORLD.h) {
  const dt = TICK;
  const r = st.size;
  if (p.frozenT > 0) { p.frozenT = Math.max(0, p.frozenT - dt); bits = 0; }
  const flying = p.flyT > 0;
  p.flyT = Math.max(0, p.flyT - dt);
  const dir = (bits & BTN.RIGHT ? 1 : 0) - (bits & BTN.LEFT ? 1 : 0);
  const slow = p.slowT > 0 ? 1 - p.slowAmt : 1;
  p.slowT = Math.max(0, p.slowT - dt);

  p.crushed = false;
  const platform = ride(p, r, solids);
  shove(p, st, solids);

  let wind = 0;
  for (const f of fans) {
    if (p.x < f.x || p.x > f.x + f.w || p.y < f.y || p.y > f.y + f.h) continue;
    wind += f.blow[0];
    if (f.blow[1]) p.vy = approach(p.vy, f.blow[1], 4600 * dt);
  }

  const onGround = p.coyote === COYOTE;
  const grip = p.iceT > 0 && onGround ? 0.07 : 1;
  p.iceT = Math.max(0, p.iceT - dt);
  const accel = (dir ? (onGround ? 5200 : 3300) : (onGround ? 4200 : 1100)) * grip;
  p.vx = approach(p.vx, dir * st.moveSpeed * slow + wind, accel * dt);

  // Jumping: buffered presses, coyote time, wall jumps, then air jumps.
  const jump = !!(bits & BTN.JUMP);
  p.jumpBuf = jump && !p.jumpHeld ? JUMP_BUFFER : Math.max(0, p.jumpBuf - dt);
  p.jumpHeld = jump;
  if (p.jumpBuf > 0) {
    let jumped = true;
    if (p.coyote > 0) {
      p.vy = Math.min(p.vy, -st.jumpSpeed * slow);
      if (platform) { p.vx += platform.vx; p.vy += Math.max(-300, Math.min(0, platform.vy)); }
    }
    else if (p.wallT > 0) {
      p.vy = -st.jumpSpeed * 0.95 * slow;
      p.vx = -p.wallDir * st.moveSpeed * 1.15;
    } else if (p.airJumps > 0) {
      p.airJumps--;
      p.vy = -st.jumpSpeed * 0.92 * slow;
    } else jumped = false;
    if (jumped) {
      p.jumpBuf = p.coyote = p.wallT = 0;
      p.rising = true;
    }
  }
  if (p.rising && !jump && p.vy < 0) { p.vy *= 0.55; p.rising = false; }
  if (p.vy >= 0) p.rising = false;

  if (flying) p.vy = approach(p.vy, ((bits & BTN.DOWN ? 1 : 0) - (jump ? 1 : 0)) * st.moveSpeed * 1.2, 4200 * dt);
  else p.vy += GRAVITY * (p.floatT > 0 ? -0.18 : st.gravityScale * (bits & BTN.DOWN ? 1.7 : 1)) * dt;
  p.floatT = Math.max(0, p.floatT - dt);
  if (p.pushT > 0) {
    p.pushT = Math.max(0, p.pushT - dt);
    p.vx = approach(p.vx, p.pushX, 7500 * dt);
    p.vy = approach(p.vy, p.pushY, 7500 * dt);
  }
  if (p.wallDir && p.wallT > 0 && dir === p.wallDir && p.vy > WALL_SLIDE) p.vy = WALL_SLIDE;
  if (st.glide && jump && !(bits & BTN.DOWN) && p.vy > GLIDE_FALL) p.vy = GLIDE_FALL;
  p.vy = Math.min(p.vy, MAX_FALL);

  p.coyote = Math.max(0, p.coyote - dt);
  p.wallT = Math.max(0, p.wallT - dt);

  // Move in small sub-steps so knockback can never tunnel through a platform.
  p.on = -1;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(p.vx), Math.abs(p.vy)) * dt / 10));
  for (let i = 0; i < steps; i++) {
    const x0 = p.x, y0 = p.y;
    const dx = p.vx * dt / steps;
    p.x += dx;
    for (const s of solids) {
      if (!dx || s.rot || !boxHits(p.x, p.y, r, s)) continue;
      p.x = dx > 0 ? s.x - r : s.x + s.w + r;
      p.vx = 0;
    }
    const dy = p.vy * dt / steps;
    p.y += dy;
    for (let j = 0; j < solids.length; j++) {
      const s = solids[j];
      if (!dy || s.rot || !boxHits(p.x, p.y, r, s)) continue;
      if (dy > 0) {
        p.y = s.y - r;
        stand(p, st, solids, j);
      } else p.y = s.y + s.h + r;
      p.vy = 0;
    }
    for (let j = 0; j < solids.length; j++) {
      const s = solids[j], n = s.rot && tiltContact(p.x, p.y, r, s);
      if (!n) continue;
      p.x += n.nx * n.depth;
      p.y += n.ny * n.depth;
      slideOn(p, s, n);
      if (solids.some((o) => !o.rot && boxHits(p.x, p.y, r, o))) {   // wedged against terrain
        p.x = x0;
        p.y = y0;
        p.vx = 0;
      }
      if (n.ny < -0.55) stand(p, st, solids, j);
    }
  }

  if (p.x < r) { p.x = r; p.vx = Math.max(0, p.vx); }
  if (p.x > WORLD.w - r) { p.x = WORLD.w - r; p.vx = Math.min(0, p.vx); }

  if (p.on >= 0 && solids[p.on].body) {
    const l = toLocal(solids[p.on], p.x, p.y);
    p.onX = l.x;
    p.onY = l.y;
  }

  if (p.coyote < COYOTE) {
    for (const d of [-1, 1]) {
      if (solids.some((s) => boxHits(p.x + d * 2, p.y, r, s))) {
        p.wallDir = d;
        p.wallT = 0.1;
      }
    }
  } else p.wallT = 0;

  // The roof throws you back down, and puts a stop to whatever was lifting you.
  p.bonked = p.y < r;
  if (p.bonked) {
    if (!solids.some((s) => boxHits(p.x, r, r, s))) p.y = r;
    p.on = -1;
    p.vy = ROOF_BOUNCE;
    p.rising = false;
    p.floatT = p.pushT = 0;
  }

  // The pit throws you back out. The server charges HP when it sees `fell`.
  const deep = pitY < WORLD.h ? pitY : WORLD.h + r;   // off screen normally, at the surface once it rises
  p.fell = p.y > deep;
  if (p.fell) {
    if (!solids.some((s) => boxHits(p.x, deep, r, s))) p.y = deep;
    p.on = -1;
    p.vy = -PIT_BOUNCE;
    p.rising = false;
    p.airJumps = st.jumps - 1;
  }
}
