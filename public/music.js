// Generated background music. One loop in D minor whose layers, tempo and
// brightness follow `level`: 0 is calm, 1 is everyone nearly dead.

const CHORDS = [   // midi notes: bass root, then the chord
  [38, 62, 65, 69], [34, 58, 62, 65], [41, 60, 65, 69], [36, 60, 64, 67],
  [38, 62, 65, 69], [34, 58, 62, 65], [31, 58, 62, 67], [33, 57, 61, 64],
];
const BASS = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0];
const ARP = [1, 2, 3, 2, 1, 3, 2, 3, 1, 2, 3, 1, 2, 3, 2, 3];
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
/** 0 below `from`, 1 above `to`, smooth between: how far a layer has faded in. */
const fade = (level, from, to) => clamp01((level - from) / (to - from));

export const stepSeconds = (level) => 60 / (102 + 30 * level) / 4;

/** How tense a snapshot is, 0 to 1. `maxHp(id)` gives a player's full health. */
export function tension(snap, maxHp) {
  if (snap.ph !== 'fight' || !snap.p.length) return snap.ph === 'countdown' ? 0.12 : 0;
  if (snap.sd) return 1;
  const left = snap.p.map((p) => (p.al ? clamp01(p.h / (maxHp(p.i) || 100)) : 0));
  const living = left.filter((_, i) => snap.p[i].al);
  const average = left.reduce((a, b) => a + b, 0) / left.length;
  const weakest = living.length ? Math.min(...living) : 0;
  return clamp01(0.12 + 0.65 * (1 - average) + 0.4 * (1 - weakest));
}

let noise = null;
function noiseFor(ctx) {
  if (noise?.sampleRate !== ctx.sampleRate) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noise;
}

/** Schedule one sixteenth note of every layer. Works on any audio context. */
export function playStep(ctx, out, step, t, level) {
  const beat = step % 16, chord = CHORDS[Math.floor(step / 16) % CHORDS.length], len = stepSeconds(level);

  const voice = (type, freq, time, vol, { attack = 0.004, cutoff, q = 1, to } = {}) => {
    if (vol < 0.002) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + time * 0.6);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    let node = o;
    if (cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = q;
      node = o.connect(f);
    }
    node.connect(g).connect(out);
    o.start(t); o.stop(t + time + 0.02);
  };
  const hiss = (time, vol, type, freq) => {
    if (vol < 0.002) return;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseFor(ctx); f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + time);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random() * 0.5, time);
  };

  // pad: always there, opens up as things heat up
  if (beat === 0) for (const n of chord.slice(1)) {
    voice('sawtooth', hz(n - 12), len * 17, 0.07, { attack: len * 3, cutoff: 420 + 1500 * level });
    voice('triangle', hz(n) * 1.003, len * 17, 0.05, { attack: len * 4 });
  }
  // bass: long notes when calm, a driving line later
  const drive = fade(level, 0.15, 0.4);
  if (beat % 8 === 0) voice('triangle', hz(chord[0]), len * 7, 0.26 * (1 - drive));
  if (BASS[beat]) voice('sawtooth', hz(chord[0]), len * 1.7, 0.24 * drive, { cutoff: 260 + 1100 * level, q: 5 });
  // drums
  if (beat % 4 === 0) voice('sine', 135, 0.22, 0.62 * (beat === 0 ? Math.max(0.35, fade(level, 0.1, 0.35)) : fade(level, 0.2, 0.4)), { to: 42, attack: 0.002 });
  if (beat % 8 === 4) hiss(0.16, 0.24 * fade(level, 0.35, 0.55), 'bandpass', 1700);
  if (beat % 4 === 2) hiss(0.05, 0.12 * fade(level, 0.25, 0.45), 'highpass', 7500);
  else hiss(0.03, 0.07 * fade(level, 0.55, 0.75), 'highpass', 8500);
  // plucked arpeggio: sparse, then constant, then an octave up
  const arp = fade(level, 0.3, 0.65);
  if (level > 0.5 || beat % 2 === 0) voice('square', hz(chord[ARP[beat]] + (level > 0.78 ? 12 : 0)), len * 1.5, 0.055 * arp, { cutoff: 900 + 2600 * level });
  // last-stand siren: a semitone rub over every other bar
  if (step % 32 >= 16 && beat % 4 === 0) voice('sawtooth', hz(chord[1] + 12 + (beat % 8 === 4 ? 1 : 0)), len * 3.5, 0.06 * fade(level, 0.7, 0.95), { cutoff: 2400, attack: 0.02 });
}

// ---------- live playback ----------

let ctx = null, bus = null, step = 0, nextAt = 0, target = 0, level = 0;
export let musicOn = localStorage.getItem('music') !== '0';

export const setLevel = (v) => { target = v; };
export function setAudible(on) { bus?.gain.setTargetAtTime(on && musicOn ? 0.5 : 0, ctx.currentTime, 0.08); }
export function toggleMusic(muted) {
  musicOn = !musicOn;
  localStorage.setItem('music', musicOn ? '1' : '0');
  setAudible(!muted);
}

export function startMusic(context, muted) {
  if (ctx) return;
  ctx = context;
  bus = ctx.createGain();
  bus.gain.value = 0;
  const glue = ctx.createDynamicsCompressor();
  bus.connect(glue).connect(ctx.destination);
  setAudible(!muted);
  setInterval(() => {
    if (ctx.state !== 'running' || document.hidden) return;
    // Tension builds within a second or two and drains slowly.
    level += (target - level) * (target > level ? 0.045 : 0.018);
    if (nextAt < ctx.currentTime) nextAt = ctx.currentTime + 0.05;   // first run, or back from a hidden tab
    while (nextAt < ctx.currentTime + 0.15) {
      if (musicOn) playStep(ctx, bus, step, nextAt, level);
      nextAt += stepSeconds(level);
      step++;
    }
  }, 40);
}
