// Starting character and match rules. Mods can override any of these with
// api.stats({...}) and api.rules({...}).

export const BASE_STATS = {
  // body
  maxHp: 100, moveSpeed: 420, jumpSpeed: 800, jumps: 1, size: 22, gravityScale: 1,
  glide: 0,          // 1 = holding jump slows your fall
  regen: 0,          // hp per second
  lives: 0,          // extra lives per round
  // gun
  damage: 28, bulletSpeed: 1000, bulletGravity: 900, bulletSize: 3.36,
  fireCooldown: 0.3, ammo: 3, reloadTime: 1.5,
  pellets: 1, burst: 1, spread: 0,       // spread in radians
  knockback: 1, bounces: 0,
  ghost: 0,          // seconds of flight during which shots ignore terrain
  range: 0,          // px before a shot vanishes, 0 = unlimited
  recoil: 1,         // multiplier on the kick you feel when shooting
  homing: 0,         // turn rate, radians per second
  explosion: 0,      // blast radius in px for a basic shot; grows with damage
  growth: 0,         // extra damage per second of flight (1 = +100%/s)
  lifesteal: 0,      // fraction of damage dealt
  poison: 0,         // extra damage dealt over 3s, as a fraction of the hit
  poisonLeech: 0,    // fraction of poison damage returned as health
  slow: 0,           // 0..0.8
  demolition: 1,     // damage multiplier against walls and chains
  // shield
  shieldTime: 0.2, shieldCooldown: 4, shieldRadius: 4,    // radius is beyond the body
  shieldBreak: 0,    // seconds of flight after which shots break shields, 0 = never
  autoParry: 0,      // seconds between automatic reflects, 0 = never
  poise: 0,          // resistance to knockback
  shieldEcho: 0,     // free follow-up shields
  reflectPower: 1,   // damage and speed multiplier on returned shots
};

export const RULES = {
  roundsToWin: 5,         // default; the host can change this in the lobby
  playOfTheGame: 1,       // 1 = show the best moment of the match before the results
  picksPerRound: 1,       // upgrades each loser takes; also a lobby setting
  cardsOffered: 3,
  pickSeconds: 15,        // per upgrade; players choose one at a time while everyone watches
  revealSeconds: 1.2,     // how long the chosen card is shown to everyone
  rerolls: 1,             // times per match a player can swap the cards they are offered
  introSeconds: 2.3,      // per player, before round 1; 0 turns the intro off
  countdownSeconds: 2,
  roundEndSeconds: 1.3,
  killCamSeconds: 3,      // slow-motion replay of the last kill; 0 turns it off
  suddenDeathAfter: 60,   // seconds; then the pit rises and swallows the level
  friendlyFire: 1,        // 1 = shots can hit you once they have left you, and shots and blasts hurt teammates; also a lobby setting
  maxShieldBounces: 2,    // a shot that has bounced off this many shields is destroyed by the next
  pitDamage: 20,
  roofDamage: 20,         // for touching the top of the screen
  barrelDamage: 45,       // at the centre of the blast; hurts everyone, whoever set it off
  cannonDamage: 22,       // per shot from a button's cannon
  crushDamage: 40,        // pinned by a moving or falling platform
  maxPlayers: 6,
};

/** How likely each kind of card is to be offered. All normal cards are equal. */
export const OFFER_WEIGHT = { normal: 10, combo: 42, mythic: 0 };   // combo is high because few are ever eligible
/** Once a player owns a combo, cards that lead to its mythics are weighted at least this much. */
export const MYTHIC_PIECE_WEIGHT = 53;
