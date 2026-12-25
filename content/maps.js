// World is 1600x900, y grows downward. A basic jump clears about 150px.
// Anything below y=900 is the pit.
//
// solids   [x, y, width, height]                       never move
// movers   { x, y, w, h, to: [x, y], seconds, phase }  mode: 'piston' slams instead of gliding
// hanging  { x, y, w, h, chainHp, on }                 `on`: index of the platform it hangs from;
//                                                      swings when a chain is shot out, falls when all are
// walls    { x, y, w, h, hp }                          bricks that can be shot or blown apart
// barrels  { x, y }                                    explode when shot, blasted or dropped far
// buttons  { x, y, does, ... }                         y is the floor it sits on; `does` is one of
//   'move' target: a mover with mode 'triggered'        'drop' target: a hanging platform
//   'wind' target: a fan, or a list of them             reverses it; `lasts` on the fan makes that temporary
//   'release' target: a hazard of type 'ball'
//   'barrels' at: [x, ...] falls from the sky           'cannon' from: [x, y], to: [x, y]
// hazards  { type: 'saw' | 'ball' | 'bumper' | 'spikes' | 'fan', ... }

const W = 1600;
const SMALL = 18;   // radius of a small bumper; the default is 34
/** Mirror the left half of a map onto the right half. */
const mirror = (list) => list.flatMap(([x, y, w, h]) => [[x, y, w, h], [W - x - w, y, w, h]]);
/** Same for movers, hanging platforms and hazards. Round things have no width; buttons default to 56. */
const flip = (list) => list.flatMap((o) => {
  const w = o.w ?? (o.does ? 56 : 0), m = { ...o, x: W - o.x - w };
  if (o.to && !o.from) m.to = [W - o.to[0] - w, o.to[1]];
  if (o.on !== undefined) m.on = o.on + 1;   // the parent's mirror image follows it in the list
  if (o.target !== undefined) m.target = o.target + 1;   // likewise
  if (o.at) m.at = o.at.map((x) => W - x);
  if (o.from) { m.from = [W - o.from[0], o.from[1]]; m.to = [W - o.to[0], o.to[1]]; }
  if (o.blow) m.blow = [-o.blow[0], o.blow[1]];
  return [o, m];
});
/** Spawns come in mirrored pairs so 1v1 always starts fair. */
const pairs = (list) => list.flatMap(([x, y]) => [[x, y], [W - x, y]]);

export default function (api) {
  api.map({ id: 'courtyard', name: 'Courtyard', hue: 168,
    solids: [[180, 780, 1240, 120], ...mirror([[330, 645, 220, 24], [120, 510, 200, 24]])],
    hanging: [{ x: 660, y: 520, w: 280, h: 24 }],
    walls: flip([{ x: 590, y: 680, w: 28, h: 100 }]), barrels: [{ x: 800, y: 760 }],
    hazards: flip([{ type: 'bumper', x: 400, y: 420, r: SMALL }]),
    buttons: flip([{ x: 140, y: 510, does: 'barrels', at: [480, 800, 1000] }]),
    spawns: pairs([[230, 740], [440, 600], [720, 480]]) });

  api.map({ id: 'gap', name: 'The Gap', hue: 210,
    solids: mirror([[90, 700, 480, 200], [90, 560, 40, 140], [330, 560, 180, 24], [140, 420, 160, 24]]),
    movers: [{ x: 680, y: 720, w: 240, h: 24, to: [680, 550], seconds: 5 }],
    hanging: [{ x: 730, y: 390, w: 140, h: 24 }],
    barrels: flip([{ x: 540, y: 680 }]),
    hazards: [{ type: 'fan', x: 570, y: 420, w: 460, h: 300, blow: [250, 0] }],
    buttons: [...flip([{ x: 160, y: 420, does: 'cannon', from: [110, 505], to: [1200, 535] }]), ...[336, 1208].map((x) => ({ x, y: 560, does: 'wind', target: 0 }))],
    spawns: pairs([[200, 660], [420, 520], [730, 680]]) });

  api.map({ id: 'chimneys', name: 'Chimneys', hue: 24,
    solids: [...mirror([[80, 760, 420, 140], [330, 470, 50, 180], [560, 560, 50, 340], [130, 610, 140, 24]]),
      [610, 790, 380, 110], [690, 430, 220, 24]],
    hazards: [...flip([{ type: 'fan', x: 500, y: 430, w: 60, h: 470, blow: [0, -640] }]),
      { type: 'saw', x: 800, y: 540, to: [800, 700], seconds: 3.5 }],
    walls: flip([{ x: 341, y: 650, w: 28, h: 110 }]), barrels: [{ x: 800, y: 410 }],
    spawns: pairs([[160, 720], [440, 720], [670, 750]]) });

  api.map({ id: 'steps', name: 'Stepping Stones', hue: 280,
    solids: [...mirror([[60, 740, 230, 30], [350, 640, 180, 30], [140, 500, 180, 30]]), [690, 520, 220, 30]],
    movers: flip([{ x: 380, y: 380, w: 170, h: 30, to: [550, 380], seconds: 5 }]),
    hanging: [{ x: 620, y: 760, w: 360, h: 30, chainHp: 108 }],
    barrels: flip([{ x: 506, y: 620 }]),
    hazards: [{ type: 'fan', x: 330, y: 220, w: 940, h: 270, blow: [300, 0], pulse: 6 }, ...flip([{ type: 'bumper', x: 600, y: 590, r: SMALL }])],
    buttons: [{ x: 772, y: 520, does: 'drop', target: 0 }],
    spawns: pairs([[170, 700], [440, 600], [700, 720]]) });

  api.map({ id: 'bunker', name: 'Bunker', hue: 95,
    solids: [[100, 800, 1400, 100], ...mirror([[100, 520, 36, 280], [300, 660, 190, 28], [400, 500, 190, 28]]),
      [760, 610, 80, 190], [640, 370, 320, 28]],
    movers: flip([{ x: 64, y: 728, w: 72, h: 66, to: [190, 728], seconds: 4.5, mode: 'piston' }]),
    hazards: [{ type: 'spikes', x: 760, y: 592, w: 80 }, ...flip([{ type: 'bumper', x: 240, y: 440, r: SMALL }])],
    walls: flip([{ x: 560, y: 690, w: 30, h: 110 }]), barrels: flip([{ x: 520, y: 780 }]),
    buttons: [{ x: 772, y: 370, does: 'barrels', at: [300, 1300, 660, 940] }],
    spawns: pairs([[200, 760], [390, 620], [660, 760]]) });

  api.map({ id: 'tower', name: 'Wrecking Yard', hue: 340,
    solids: [[560, 700, 480, 200], ...mirror([[90, 790, 330, 110], [240, 600, 190, 24], [80, 460, 170, 24], [430, 430, 170, 24]]),
      [700, 570, 200, 24]],
    movers: flip([{ x: 440, y: 790, w: 100, h: 24, to: [440, 520], mode: 'triggered' }]),
    buttons: flip([{ x: 340, y: 790, does: 'move', target: 0 }]), barrels: flip([{ x: 710, y: 680 }]),
    hazards: [{ type: 'ball', x: 800, y: -50, length: 500, swing: 0.95, seconds: 4.2 }],
    spawns: pairs([[200, 750], [330, 560], [620, 660]]) });

  api.map({ id: 'sawmill', name: 'Sawmill', hue: 45,
    solids: mirror([[120, 780, 500, 120], [150, 630, 200, 24], [420, 510, 180, 24]]),
    movers: [{ x: 640, y: 700, w: 140, h: 24, to: [820, 700], seconds: 4 }],
    hanging: [{ x: 690, y: 400, w: 220, h: 24 }],
    hazards: flip([{ type: 'saw', x: 190, y: 780, to: [560, 780], seconds: 5 }, { type: 'bumper', x: 270, y: 440, r: SMALL }]),
    barrels: flip([{ x: 578, y: 490 }]),
    buttons: flip([{ x: 270, y: 630, does: 'barrels', at: [1400, 1090, 800] }]),
    spawns: pairs([[200, 590], [510, 470], [750, 360]]) });

  api.map({ id: 'windworks', name: 'Windworks', hue: 190,
    solids: [[560, 760, 480, 140], ...mirror([[50, 650, 260, 30], [110, 440, 180, 24]])],
    movers: [{ x: 700, y: 590, w: 200, h: 24, to: [700, 330], seconds: 6 }],
    hazards: flip([{ type: 'fan', x: 325, y: 300, w: 220, h: 600, blow: [0, -560], lasts: 4 }, { type: 'bumper', x: 435, y: 380, r: 30 }]),
    walls: [{ x: 785, y: 660, w: 30, h: 100 }], barrels: flip([{ x: 745, y: 740 }]),
    buttons: flip([{ x: 114, y: 440, does: 'cannon', from: [800, 40], to: [1420, 630] }]).concat({ x: 880, y: 760, does: 'wind', target: [0, 1] }),
    spawns: pairs([[150, 610], [620, 720], [200, 400]]) });

  api.map({ id: 'pinball', name: 'Pinball', hue: 310,
    solids: [[200, 800, 1200, 100], ...mirror([[230, 630, 180, 24]])],
    movers: flip([{ x: 540, y: 796, w: 120, h: 70, to: [540, 700], seconds: 3.6, mode: 'piston' }]),
    hanging: [{ x: 690, y: 560, w: 220, h: 24 }],
    hazards: [...flip([{ type: 'bumper', x: 520, y: 480 }, { type: 'bumper', x: 150, y: 520, r: 28 }]), { type: 'bumper', x: 800, y: 370 }],
    walls: flip([{ x: 455, y: 700, w: 28, h: 100 }]),
    buttons: [{ x: 772, y: 800, does: 'barrels', at: [320, 1280, 800] }],
    spawns: pairs([[320, 590], [330, 760], [730, 520]]) });

  api.map({ id: 'foundry', name: 'The Foundry', hue: 8,
    solids: [[150, 840, 1300, 60], ...mirror([[110, 690, 250, 24], [60, 520, 150, 24]])],
    hanging: [...flip([{ x: 420, y: 570, w: 200, h: 24, chainHp: 56 }]), { x: 700, y: 450, w: 200, h: 24 }],
    hazards: [{ type: 'spikes', x: 480, y: 822, w: 640 }, { type: 'fan', x: 480, y: 610, w: 640, h: 215, blow: [-260, 0], pulse: 7 }, ...flip([{ type: 'bumper', x: 320, y: 450, r: SMALL }])],
    barrels: flip([{ x: 440, y: 820 }]),
    buttons: [{ x: 90, y: 520, does: 'drop', target: 2 }, { x: 1454, y: 520, does: 'drop', target: 2 }],
    spawns: pairs([[200, 650], [520, 530], [750, 410]]) });

  // No ground at all. Cut the wrong chain and everything below goes with it.
  api.map({ id: 'chandelier', name: 'The Chandelier', hue: 255,
    hanging: [
      ...flip([{ x: 130, y: 330, w: 300, h: 24, chainHp: 108 }, { x: 465, y: 440, w: 150, h: 24 }]),   // 0-3
      { x: 640, y: 310, w: 320, h: 24, chainHp: 108 },                                                // 4
      ...flip([{ x: 170, y: 560, w: 220, h: 24, on: 0 }, { x: 475, y: 660, w: 130, h: 24, on: 2 }]),   // 5-8
      { x: 680, y: 510, w: 240, h: 24, on: 4 },                                                       // 9
      { x: 710, y: 710, w: 180, h: 24, on: 9 },                                                       // 10
    ],
    barrels: [{ x: 800, y: 290 }, ...flip([{ x: 355, y: 540 }])],
    spawns: pairs([[210, 290], [250, 520], [710, 270]]) });

  // A walled-in vault full of barrels, with catapults to throw you onto its roof.
  api.map({ id: 'vault', name: 'The Vault', hue: 150,
    solids: [[100, 800, 1400, 100], [590, 560, 420, 30], ...mirror([[150, 640, 210, 24], [250, 450, 180, 24]])],
    walls: [...flip([{ x: 600, y: 590, w: 32, h: 210, hp: 120 }]), { x: 784, y: 470, w: 32, h: 90 }],
    barrels: flip([{ x: 700, y: 780 }, { x: 755, y: 780 }]),
    movers: flip([{ x: 460, y: 776, w: 110, h: 24, to: [460, 520], mode: 'triggered' }]),
    hazards: flip([{ type: 'bumper', x: 510, y: 330, r: SMALL }]),   // right above the catapults
    buttons: [...flip([{ x: 380, y: 800, does: 'move', target: 0 }]), ...flip([{ x: 270, y: 450, does: 'cannon', from: [60, 470], to: [1300, 610] }])],
    spawns: pairs([[200, 760], [220, 600], [680, 520]]) });

  // Three wrecking balls in step. Shoot a chain, or stand on a button, and one comes loose.
  api.map({ id: 'swingshift', name: 'Swing Shift', hue: 28,
    solids: [[600, 800, 400, 100], [700, 520, 200, 24], ...mirror([[80, 760, 420, 140], [170, 430, 160, 24], [420, 600, 150, 24]])],
    walls: [...flip([{ x: 380, y: 660, w: 30, h: 100 }]), ...flip([{ x: 690, y: 700, w: 30, h: 100 }])],
    barrels: [{ x: 800, y: 780 }],
    hazards: [{ type: 'ball', x: 800, y: -60, r: 55, length: 500, swing: 0.65, seconds: 3.6, damage: 25, looseDamage: 45, chainHp: 112 },
      ...flip([{ type: 'ball', x: 250, y: -60, length: 400, swing: 0.5, seconds: 3.6 }])],
    buttons: [{ x: 480, y: 600, does: 'release', target: 0 }, { x: 1064, y: 600, does: 'release', target: 0 }],
    spawns: pairs([[160, 720], [310, 720], [445, 560]]) });
}
