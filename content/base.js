// Starting character and match rules. Mods can override any of these with
// api.stats({...}) and api.rules({...}).

export const BASE_STATS = {
  // body
  maxHp: 100, moveSpeed: 420, jumpSpeed: 800, jumps: 1, size: 22, gravityScale: 1,
  glide: 0,          // 1 = holding jump slows your fall
  regen: 0,          // hp per second
  lives: 0,          // extra lives per round
  // gun
  damage: 35, bulletSpeed: 1000, bulletGravity: 900, bulletSize: 6,
  fireCooldown: 0.3, ammo: 3, reloadTime: 1.5,
  pellets: 1, burst: 1, spread: 0,       // spread in radians
  knockback: 1, bounces: 0,
  range: 0,          // px before a shot vanishes, 0 = unlimited
  recoil: 1,         // multiplier on the kick you feel when shooting
  homing: 0,         // turn rate, radians per second
  explosion: 0,      // blast radius in px
  growth: 0,         // extra damage per second of flight (1 = +100%/s)
  lifesteal: 0,      // fraction of damage dealt
  poison: 0,         // extra damage dealt over 3s, as a fraction of the hit
  poisonLeech: 0,    // fraction of poison damage returned as health
  slow: 0,           // 0..0.8
  // shield
  shieldTime: 0.3, shieldCooldown: 4, shieldRadius: 28,   // radius is beyond the body
  shieldEcho: 0,     // free follow-up shields
  reflectPower: 1,   // damage and speed multiplier on returned shots
};

export const RULES = {
  roundsToWin: 5,
  cardsOffered: 4,
  pickSeconds: 25,
  countdownSeconds: 2,
  roundEndSeconds: 1.8,
  suddenDeathAfter: 60,   // seconds; then everyone bleeds until someone is left
  friendlyFire: 1,        // 1 = your own bullets can hit you once they have left you
  pitDamage: 20,
  crushDamage: 40,        // pinned by a moving or falling platform
  maxPlayers: 6,
};

export const RARITY_WEIGHT = { common: 10, uncommon: 5, rare: 2, combo: 30 };   // combo is high because few are ever eligible
