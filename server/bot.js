import { BTN, WORLD } from '../shared/physics.js';
import { hazardAt } from '../shared/world.js';

/** Low-arc launch angle that lands on (dx, dy), or null if out of range. */
export function aimArc(dx, dy, v, g) {
  if (g < 1) return Math.atan2(dy, dx);
  const ax = Math.abs(dx) || 0.001, up = -dy;
  const disc = v ** 4 - g * (g * ax * ax + 2 * up * v * v);
  if (disc < 0) return null;
  const a = Math.atan((v * v - Math.sqrt(disc)) / (g * ax));
  return dx >= 0 ? -a : Math.PI + a;
}

const hasFloor = (game, x, y) => game.solids.some((s) => !s.gone && x > s.x && x < s.x + s.w && s.y > y);

export function botInput(game, p) {
  const m = p.botThink;
  const rnd = game.random;
  const foe = game.players.filter((o) => o.alive && o !== p)
    .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
  if (!foe) return { bits: 0, aim: p.aim };
  let bits = 0;

  // Re-decide a few times a second so bots feel human rather than perfect.
  if (!(m.next > game.tickNo)) {
    m.next = game.tickNo + 12 + Math.floor(rnd() * 25);
    const gap = Math.abs(foe.x - p.x);
    m.dir = gap > 520 ? Math.sign(foe.x - p.x) : gap < 180 ? -Math.sign(foe.x - p.x) : [-1, 0, 1][Math.floor(rnd() * 3)];
    m.jump = rnd() < 0.35 || foe.y < p.y - 120;
    m.error = (rnd() - 0.5) * 0.16;
    m.trigger = rnd() < 0.75;
  }

  // With a short-range gun, close in.
  const reach = p.stats.range ? p.stats.range + p.stats.size : Infinity;
  const dist = Math.hypot(foe.x - p.x, foe.y - p.y);
  if (dist > reach * 0.7) m.dir = Math.sign(foe.x - p.x);

  // Never walk off a ledge into the pit; if falling with no floor, head inward.
  let dir = m.dir;
  if (!hasFloor(game, p.x, p.y)) { dir = Math.sign(WORLD.w / 2 - p.x) || 1; m.jump = true; }
  else if (dir && !hasFloor(game, p.x + dir * 60, p.y)) dir = -dir;
  // Back away from saws, balls and spikes, and hop while doing it.
  for (const h of game.map.hazards) {
    if (!h.damage) continue;
    const at = hazardAt(h, game.roundTick + 8);
    const x = h.r ? at.x : Math.min(h.x + h.w, Math.max(h.x, p.x)), y = at.y;
    if (Math.hypot(x - p.x, y - p.y) > (h.r ?? 0) + p.stats.size + 60) continue;
    const away = Math.sign(p.x - x) || (p.x < WORLD.w / 2 ? 1 : -1);
    if (hasFloor(game, p.x + away * 60, p.y)) dir = away;
    m.jump = true;
  }
  if (dir < 0) bits |= BTN.LEFT;
  if (dir > 0) bits |= BTN.RIGHT;
  if (m.jump && game.tickNo % 24 < 18) bits |= BTN.JUMP;

  const s = p.stats;
  const flight = Math.hypot(foe.x - p.x, foe.y - p.y) / s.bulletSpeed;
  const angle = aimArc(foe.x + foe.vx * flight * 0.6 - p.x, foe.y - p.y, s.bulletSpeed, s.bulletGravity);
  const aim = (angle ?? Math.atan2(-1, Math.sign(foe.x - p.x))) + m.error;
  if (angle !== null && m.trigger && dist < reach + foe.stats.size) bits |= BTN.FIRE;

  const danger = game.bullets.some((b) => {
    if (b.owner === p.id && (!b.armed || b.ownerSafe)) return false;
    const dx = p.x - b.x, dy = p.y - b.y;
    return Math.hypot(dx, dy) < 150 && dx * b.vx + dy * b.vy > 0;
  });
  if (danger && !m.sawDanger) m.block = rnd() < 0.55;
  m.sawDanger = danger;
  if (danger && m.block) bits |= BTN.SHIELD;
  return { bits, aim };
}
