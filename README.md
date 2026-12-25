# more-rounds

A moddable multiplayer platform fighter inspired by ROUNDS. Everyone starts with a basic arcing shot and a short shield that sends shots back. The last one standing wins the round; every loser picks an upgrade, one at a time while everyone watches. First to 5 rounds wins. The host can change the rounds to win (1 to 15) and upgrades per loss (1 to 5) in the lobby, turn friendly fire on or off, and split everyone into two or three teams.

Each round ends with a slow-motion replay of the last kill. Everyone pressing Space skips it. Before the results, the best moment of the match is replayed as the Play of the Game; `rateKill` in `server/game.js` decides which one that is, and the rule `playOfTheGame: 0` turns it off. The rules `killCamSeconds`, `rerolls`, `pickSeconds` and `revealSeconds` change how these work, and emotes live in `shared/emotes.js`.

With teams, the last team standing wins the round and every loser on the other teams picks an upgrade. Click a player's team in the lobby to change it: the host can move anyone, others only themselves. With friendly fire on, shots and explosions can hurt you and your teammates; with it off they pass you by. Barrels hurt everyone either way. Homing shots, mines and auras never go after teammates.

 After 60 seconds the pit rises and swallows the level.

## Play

```
npm install
npm start
```

Open http://localhost:3000, create a room, and share the invite link. Rooms hold 2 to 6 players, bots included.

- **Same network:** open the page using one of the network addresses the server prints, then copy the invite link from there. A `localhost` link only works on your own machine.
- **Over the internet:** use Tailscale, forward port 3000, or run the server on any Node host.
- Set the `PORT` environment variable to use another port.

| Control | Action |
| --- | --- |
| A / D | Move |
| Space or W | Jump, wall jump |
| S | Fall faster |
| Left click | Shoot |
| Right click | Shield. A shot can bounce off two shields; a third destroys it. Also blocks the pit's damage if it is up when you hit the bottom |
| 1 to 6 | Emotes: laugh, angry, shock, cool, taunt, bored |
| R | On your turn to pick: swap the cards you were offered, once per match |
| M | Mute everything |
| N | Music on or off |

Touching the top of the screen hurts and throws you back down, like the pit does in reverse. A shield blocks the damage but not the shove.

## Mods

Put a `.js` file in `mods/` and restart the server. Only the host needs it. Mods run as normal Node code with full access to the host's machine, so only install ones you trust. `mods/example-mod.js` is a working example, and the built-in cards in `content/cards.js` use the same api.

```js
export default function (api) {
  api.card({
    id: 'mymod:railgun', name: 'Railgun', desc: 'No arc at all.',
    requires: ['flat-shot'],              // optional: only offered to players who own these
    unique: true,                         // optional: one per player
    stats: ['+Perfectly flat shots', '-Slow reload'],   // display text
    apply(stats) { stats.bulletGravity = 0; stats.reloadTime += 1; },
    hooks: { onHit({ game, victim }) { game.blast(victim.x, victim.y, 80, 10, null); } },
  });
  api.map({ id: 'mymod:flat', name: 'Flat', hue: 200,
    solids: [[100, 700, 1400, 200]],      // x, y, width, height in a 1600x900 world
    spawns: [[300, 660], [1300, 660], [600, 660], [1000, 660], [450, 660], [1150, 660]] });
  api.stats({ jumps: 2 });                // change the starting character
  api.rules({ roundsToWin: 3 });          // change match rules
  api.removeCard('leech');                // also removeMap(id)
}
```

Every normal card is equally likely to be offered. A card with `requires` is a combo, which makes it likely to show up once unlocked. List an id twice to require two copies. The built-in combos are in `content/combos.js`.

`content/parts.js` has helpers for common effects: `thrust` (push a player along), `layPatch` (coat the ground), `stickBomb` and `layMine`. `content/impact.js` shows them in use.

A card with `kind: 'mythic'` is never offered. A player gets it for free as soon as they own everything in its `requires`. Each player can only have one mythic per match; if a card completes two at once, one is picked at random. The built-in ones each need two combos and are in `content/mythics.js`.

### Moving map parts

`api.map` also takes `movers`, `hanging` and `hazards`. Only `spawns` and either `solids` or `hanging` are required.

```js
movers: [
  { x: 300, y: 600, w: 200, h: 24, to: [900, 600], seconds: 4 },                 // glides there and back
  { x: 540, y: 796, w: 120, h: 70, to: [540, 700], seconds: 3, mode: 'piston' }, // slams out, launches or shoves
],
hanging: [{ x: 660, y: 500, w: 280, h: 24, chainHp: 80 }],   // swings from the last chain, then falls
// add `on: 0` to hang a platform from hanging[0] instead of the ceiling; it swings and falls with it
hazards: [
  { type: 'saw', x: 200, y: 780, to: [560, 780], seconds: 5 },
  { type: 'ball', x: 800, y: -50, length: 500, swing: 0.95, seconds: 4, chainHp: 80 },   // x, y is the pivot; shoot the chain and it comes loose
  { type: 'spikes', x: 480, y: 822, w: 640 },
  { type: 'bumper', x: 520, y: 480 },
  { type: 'fan', x: 325, y: 300, w: 220, h: 600, blow: [0, -560] },         // wind speed, x and y; bends shots too
  { type: 'fan', x: 330, y: 220, w: 940, h: 270, blow: [300, 0], pulse: 6 },    // gusts that come and go every 6s
],
```

Things players can break or set off:

```js
walls: [{ x: 600, y: 680, w: 28, h: 100, hp: 96 }],   // bricks
barrels: [{ x: 800, y: 760 }],                         // hurt everyone nearby, and set each other off
buttons: [                                             // y is the floor; any player touching it sets it off
  { x: 340, y: 790, does: 'move', target: 0 },         // movers[0], which needs mode: 'triggered'
  { x: 772, y: 520, does: 'drop', target: 0 },         // cuts every chain of hanging[0]
  { x: 336, y: 560, does: 'wind', target: 0 },         // reverses hazards[0], which must be a fan; give the fan `lasts: 4` to make it temporary
  { x: 480, y: 600, does: 'release', target: 0 },      // cuts hazards[0] loose, which must be a ball
  { x: 140, y: 510, does: 'barrels', at: [480, 800] }, // drops barrels from the sky
  { x: 160, y: 420, does: 'cannon', from: [110, 505], to: [1200, 535], shots: 6 },
],
```

Buttons accept `cooldown` in seconds. Triggered movers slide out in `seconds`, wait for `hold`, then return.

Bumpers throw players and bounce bullets. `phase` (0 to 1) offsets the timing of anything that moves. Damaging hazards accept `damage`, and all but fans accept `knock`. Defaults are in `shared/world.js`.

Your own bullets can hit you once they have left you. Turn friendly fire off in the lobby, or set the `friendlyFire` rule to 0, to stop that, or set `bullet.ownerSafe = true` in a hook to exempt one shot.

All stats and rules are listed in `content/base.js`.

| Hook | Receives (plus `game`) |
| --- | --- |
| `onRoundStart` | `player` |
| `onTick` | `player`, `dt` |
| `onShoot`, `onShield` | `player` |
| `onBulletTick` | `player`, `bullet`, `dt` |
| `onBounce`, `onLand` (final impact with terrain) | `player`, `bullet` |
| `onHit` | `player`, `victim`, `bullet`, `damage` |
| `onHitBarrel` | `player`, `bullet`, `barrel` |
| `onReflect` | `player`, `bullet`, `attacker` |
| `onHurt` | `player`, `attacker`, `damage` |
| `onBlast` | `player`, `x`, `y`, `radius`, `damage` |
| `onSlam` (Ground Pound) | `player` |
| `onRevive` | `player`, `attacker` |
| `onDeath` | `player`, `attacker` |
| `onKill` | `player`, `victim` |

Useful `game` methods: `hostile(player, other)` (use it to skip the player and their teammates when picking targets), `damage`, `heal`, `blast`, `spawnBullet`, `teleport`, `swap`, `freeze`, `blastRadius(bullet)`, and `addZone` for things that stay in the world, like mines. `player.mem` is scratch space for cards, wiped every round. In bullet hooks `player` can be undefined if the owner has left.

## Code

- `shared/physics.js`: movement, run by both server and browser
- `shared/world.js`, `shared/slab.js`: moving platforms and hazards, and swinging platforms; also run by both
- `server/game.js`: match rules and combat, no networking
- `server/index.js`: web server, rooms, WebSockets
- `public/`: browser client (`faces.js`, `intro.js` and `music.js` are self-contained)
- `public/hats.js`: hats and hair (update `HATS` in `content/cast.js` when you add one)
- `content/cast.js`: nicknames for the intro; `content/roasts.js`: end-of-match roasts
- `npm test`: simulation tests and a two-client network test
