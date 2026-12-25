// World is 1600x900, y grows downward. A basic jump clears about 150px.
// Anything below y=900 is the pit.
//
// solids   [x, y, width, height]                       never move
// movers   { x, y, w, h, to: [x, y], seconds, phase }  mode: 'piston' slams instead of gliding
// hanging  { x, y, w, h, chainHp, on }                 `on`: index of the platform it hangs from;
//                                                      swings when a chain is shot out, falls when all are
// hazards  { type: 'saw' | 'ball' | 'bumper' | 'spikes' | 'fan', ... }

const W = 1600;
/** Mirror the left half of a map onto the right half. */
const mirror = (list) => list.flatMap(([x, y, w, h]) => [[x, y, w, h], [W - x - w, y, w, h]]);
/** Same for movers, hanging platforms and hazards. Round things have no width. */
const flip = (list) => list.flatMap((o) => {
  const w = o.w ?? 0, m = { ...o, x: W - o.x - w };
  if (o.to) m.to = [W - o.to[0] - w, o.to[1]];
  if (o.on !== undefined) m.on = o.on + 1;   // the parent's mirror image follows it in the list
  if (o.blow) m.blow = [-o.blow[0], o.blow[1]];
  return [o, m];
});
/** Spawns come in mirrored pairs so 1v1 always starts fair. */
const pairs = (list) => list.flatMap(([x, y]) => [[x, y], [W - x, y]]);

export default function (api) {
  api.map({ id: 'courtyard', name: 'Courtyard', hue: 168,
    solids: [[180, 780, 1240, 120], ...mirror([[330, 645, 220, 24], [120, 510, 200, 24]])],
    hanging: [{ x: 660, y: 520, w: 280, h: 24 }],
    spawns: pairs([[230, 740], [440, 600], [720, 480]]) });

  api.map({ id: 'gap', name: 'The Gap', hue: 210,
    solids: mirror([[90, 700, 480, 200], [90, 560, 40, 140], [330, 560, 180, 24], [140, 420, 160, 24]]),
    movers: [{ x: 680, y: 720, w: 240, h: 24, to: [680, 550], seconds: 5 }],
    hanging: [{ x: 730, y: 390, w: 140, h: 24 }],
    spawns: pairs([[200, 660], [420, 520], [730, 680]]) });

  api.map({ id: 'chimneys', name: 'Chimneys', hue: 24,
    solids: [...mirror([[80, 760, 420, 140], [330, 470, 50, 180], [560, 560, 50, 340], [130, 610, 140, 24]]),
      [610, 790, 380, 110], [690, 430, 220, 24]],
    hazards: [...flip([{ type: 'fan', x: 500, y: 430, w: 60, h: 470, blow: [0, -640] }]),
      { type: 'saw', x: 800, y: 540, to: [800, 700], seconds: 3.5 }],
    spawns: pairs([[160, 720], [440, 720], [670, 750]]) });

  api.map({ id: 'steps', name: 'Stepping Stones', hue: 280,
    solids: [...mirror([[60, 740, 230, 30], [350, 640, 180, 30], [140, 500, 180, 30]]), [690, 520, 220, 30]],
    movers: flip([{ x: 380, y: 380, w: 170, h: 30, to: [550, 380], seconds: 5 }]),
    hanging: [{ x: 620, y: 760, w: 360, h: 30, chainHp: 135 }],
    spawns: pairs([[170, 700], [440, 600], [700, 720]]) });

  api.map({ id: 'bunker', name: 'Bunker', hue: 95,
    solids: [[100, 800, 1400, 100], ...mirror([[100, 520, 36, 280], [300, 660, 190, 28], [400, 500, 190, 28]]),
      [760, 610, 80, 190], [640, 370, 320, 28]],
    movers: flip([{ x: 64, y: 728, w: 72, h: 66, to: [190, 728], seconds: 4.5, mode: 'piston' }]),
    hazards: [{ type: 'spikes', x: 760, y: 592, w: 80 }],
    spawns: pairs([[200, 760], [390, 620], [660, 760]]) });

  api.map({ id: 'tower', name: 'Wrecking Yard', hue: 340,
    solids: [[560, 700, 480, 200], ...mirror([[90, 790, 330, 110], [240, 600, 190, 24], [80, 460, 170, 24], [430, 430, 170, 24]]),
      [700, 570, 200, 24]],
    hazards: [{ type: 'ball', x: 800, y: -50, length: 500, swing: 0.95, seconds: 4.2 }],
    spawns: pairs([[200, 750], [330, 560], [620, 660]]) });

  api.map({ id: 'sawmill', name: 'Sawmill', hue: 45,
    solids: mirror([[120, 780, 500, 120], [150, 630, 200, 24], [420, 510, 180, 24]]),
    movers: [{ x: 640, y: 700, w: 140, h: 24, to: [820, 700], seconds: 4 }],
    hanging: [{ x: 690, y: 400, w: 220, h: 24 }],
    hazards: flip([{ type: 'saw', x: 190, y: 780, to: [560, 780], seconds: 5 }]),
    spawns: pairs([[200, 590], [510, 470], [750, 360]]) });

  api.map({ id: 'windworks', name: 'Windworks', hue: 190,
    solids: [[560, 760, 480, 140], ...mirror([[50, 650, 260, 30], [110, 440, 180, 24]])],
    movers: [{ x: 700, y: 590, w: 200, h: 24, to: [700, 330], seconds: 6 }],
    hazards: flip([{ type: 'fan', x: 325, y: 300, w: 220, h: 600, blow: [0, -560] }, { type: 'bumper', x: 435, y: 380, r: 30 }]),
    spawns: pairs([[150, 610], [620, 720], [200, 400]]) });

  api.map({ id: 'pinball', name: 'Pinball', hue: 310,
    solids: [[200, 800, 1200, 100], ...mirror([[230, 630, 180, 24]])],
    movers: flip([{ x: 540, y: 796, w: 120, h: 70, to: [540, 700], seconds: 3.6, mode: 'piston' }]),
    hanging: [{ x: 690, y: 560, w: 220, h: 24 }],
    hazards: [...flip([{ type: 'bumper', x: 520, y: 480 }, { type: 'bumper', x: 150, y: 520, r: 28 }]), { type: 'bumper', x: 800, y: 370 }],
    spawns: pairs([[320, 590], [330, 760], [730, 520]]) });

  api.map({ id: 'foundry', name: 'The Foundry', hue: 8,
    solids: [[150, 840, 1300, 60], ...mirror([[110, 690, 250, 24], [60, 520, 150, 24]])],
    hanging: [...flip([{ x: 420, y: 570, w: 200, h: 24, chainHp: 70 }]), { x: 700, y: 450, w: 200, h: 24 }],
    hazards: [{ type: 'spikes', x: 480, y: 822, w: 640 }],
    spawns: pairs([[200, 650], [520, 530], [750, 410]]) });

  // No ground at all. Cut the wrong chain and everything below goes with it.
  api.map({ id: 'chandelier', name: 'The Chandelier', hue: 255,
    hanging: [
      ...flip([{ x: 130, y: 330, w: 300, h: 24, chainHp: 135 }, { x: 465, y: 440, w: 150, h: 24 }]),   // 0-3
      { x: 640, y: 310, w: 320, h: 24, chainHp: 135 },                                                // 4
      ...flip([{ x: 170, y: 560, w: 220, h: 24, on: 0 }, { x: 475, y: 660, w: 130, h: 24, on: 2 }]),   // 5-8
      { x: 680, y: 510, w: 240, h: 24, on: 4 },                                                       // 9
      { x: 710, y: 710, w: 180, h: 24, on: 9 },                                                       // 10
    ],
    spawns: pairs([[210, 290], [250, 520], [710, 270]]) });
}
