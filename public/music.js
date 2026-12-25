// Generated background music. Three tracks, one per round in turn, whose layers,
// tempo and brightness follow `level`: 0 is calm, 1 is everyone nearly dead.

// Chords are midi notes: bass root, then the chord. Patterns are 16 steps long.
// `bass` holds semitones above the root, or null for a rest.
const _ = null;
const TRACKS = [
  { name: 'Neon', bpm: [102, 132], swing: 0,   // driving synth, D minor
    chords: [[38, 62, 65, 69], [34, 58, 62, 65], [41, 60, 65, 69], [36, 60, 64, 67], [38, 62, 65, 69], [34, 58, 62, 65], [31, 58, 62, 67], [33, 57, 61, 64]],
    bass: [0, _, _, 0, _, _, 0, _, 0, _, _, 0, _, 0, 0, _], bassWave: 'sawtooth',
    kick: [0, 4, 8, 12], snare: [4, 12], arp: [1, 2, 3, 2, 1, 3, 2, 3, 1, 2, 3, 1, 2, 3, 2, 3], arpWave: 'square', arpLength: 1.5, pad: 'sawtooth' },
  { name: 'Heist', bpm: [94, 118], swing: 0.3,   // swaggering walking bass, E minor
    chords: [[40, 59, 64, 67], [40, 59, 62, 67], [45, 60, 64, 69], [45, 60, 64, 67], [40, 59, 64, 67], [43, 59, 62, 67], [48, 60, 64, 67], [47, 57, 63, 66]],
    bass: [0, _, _, 0, 3, _, 5, _, 6, _, 7, _, _, 10, 7, _], bassWave: 'triangle', bassGain: 1.5,
    kick: [0, 3, 10], snare: [4, 12], ghost: [7, 9, 15], arp: [_, _, 3, _, _, _, 2, 3, _, _, 3, _, _, 1, _, 2], arpWave: 'sawtooth', arpLength: 0.8, pad: 'triangle' },
  { name: 'Foundry', bpm: [120, 146], swing: 0,   // heavy and mechanical, C phrygian
    chords: [[36, 60, 63, 67], [36, 60, 63, 67], [37, 61, 65, 68], [36, 60, 63, 67], [44, 60, 63, 68], [43, 58, 62, 67], [37, 61, 65, 68], [43, 59, 62, 65]],
    bass: [0, 0, _, 0, 0, _, 0, _, 0, 0, _, 0, 12, _, 1, _], bassWave: 'square', bassGain: 0.6,
    kick: [0, 6, 8, 14], snare: [8], clang: [3, 6, 11, 14], arp: [1, _, _, 2, _, _, 3, _, 1, _, _, 2, _, _, 3, 2], arpWave: 'triangle', arpLength: 2.6, arpGain: 2, pad: 'sawtooth' },
];
export const TRACK_COUNT = TRACKS.length;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
/** 0 below `from`, 1 above `to`, smooth between: how far a layer has faded in. */
const fade = (level, from, to) => clamp01((level - from) / (to - from));

export const stepSeconds = (level, track = 0) => {
  const [slow, fast] = TRACKS[track].bpm;
  return 60 / (slow + (fast - slow) * level) / 4;
};

/** How tense a snapshot is, 0 to 1. `maxHp(id)` gives a player's full health. */
export function tension(snap, maxHp) {
  if (snap.ph !== 'fight' || !snap.p.length) return snap.ph === 'intro' ? 0.55 : snap.ph === 'countdown' ? 0.12 : 0;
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
export function playStep(ctx, out, step, t, level, track = 0) {
  const T = TRACKS[track], beat = step % 16, chord = T.chords[Math.floor(step / 16) % T.chords.length], len = stepSeconds(level, track);
  if (beat % 2) t += len * T.swing;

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
    voice(T.pad, hz(n - 12), len * 17, 0.07, { attack: len * 3, cutoff: 420 + 1500 * level });
    voice('triangle', hz(n) * 1.003, len * 17, 0.05, { attack: len * 4 });
  }
  // bass: long notes when calm, a driving line later
  const drive = fade(level, 0.15, 0.4);
  if (beat % 8 === 0) voice('triangle', hz(chord[0]), len * 7, 0.26 * (1 - drive));
  if (T.bass[beat] !== null) voice(T.bassWave, hz(chord[0] + T.bass[beat]), len * 1.7, 0.24 * drive * (T.bassGain ?? 1), { cutoff: 260 + 1100 * level, q: 5 });
  // drums
  if (T.kick.includes(beat)) voice('sine', 135, 0.22, 0.62 * (beat === 0 ? Math.max(0.35, fade(level, 0.1, 0.35)) : fade(level, 0.2, 0.4)), { to: 42, attack: 0.002 });
  if (T.ghost?.includes(beat)) hiss(0.06, 0.09 * fade(level, 0.4, 0.6), 'bandpass', 2100);
  if (T.clang?.includes(beat)) voice('square', 523 * (beat % 2 ? 1.41 : 1), 0.09, 0.045 * fade(level, 0.3, 0.6));
  if (T.snare.includes(beat)) hiss(0.16, 0.24 * fade(level, 0.35, 0.55), 'bandpass', 1700);
  if (beat % 4 === 2) hiss(0.05, 0.12 * fade(level, 0.25, 0.45), 'highpass', 7500);
  else hiss(0.03, 0.07 * fade(level, 0.55, 0.75), 'highpass', 8500);
  // plucked arpeggio: sparse, then constant, then an octave up
  const arp = fade(level, 0.3, 0.65);
  if (T.arp[beat] !== null && (level > 0.5 || beat % 2 === 0)) voice(T.arpWave, hz(chord[T.arp[beat]] + (level > 0.78 ? 12 : 0)), len * T.arpLength, 0.055 * arp * (T.arpGain ?? 1), { cutoff: 900 + 2600 * level });
  // last-stand siren: a semitone rub over every other bar
  if (step % 32 >= 16 && beat % 4 === 0) voice('sawtooth', hz(chord[1] + 12 + (beat % 8 === 4 ? 1 : 0)), len * 3.5, 0.06 * fade(level, 0.7, 0.95), { cutoff: 2400, attack: 0.02 });
}

// ---------- live playback ----------

let track = 0, nextTrack = 0;
let ctx = null, bus = null, voices = null, step = 0, nextAt = 0, target = 0, level = 0;
export let musicOn = localStorage.getItem('music') !== '0';

/** Pick the track for a round. It changes at the next bar line. */
export const setTrack = (round) => { nextTrack = Math.max(0, round) % TRACKS.length; };
export const setLevel = (v) => { target = v; };
let wanted = false, playing = false;   // sound switched on; this window is in a room
export function setAudible(on) { wanted = on; mix(); }
/** Music only plays while connected to a room. */
export function setPlaying(on) { playing = on; if (on) claim(); else release(); mix(); }

// Several windows of the game on one computer must not play over each other, so
// they share one slot: the window used last has it.
const SLOT = 'musicWindow', me = Math.random().toString(36).slice(2);
const claim = () => { if (playing && !document.hidden) localStorage.setItem(SLOT, me); };
const release = () => { if (localStorage.getItem(SLOT) === me) localStorage.removeItem(SLOT); };
function ours() {
  if (!playing || document.hidden) return false;
  if (!localStorage.getItem(SLOT)) claim();   // whoever had it has gone
  return localStorage.getItem(SLOT) === me;
}
let gain = -1;
function mix() {
  const v = wanted && musicOn && ours() ? 0.5 : 0;
  if (!ctx || v === gain) return;
  gain = v;
  bus.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
}
/** Each track gets its own channel, so notes still ringing from the last one can be cut. */
function newVoices(t) {
  voices?.gain.setTargetAtTime(0, t, 0.02);
  voices = ctx.createGain();
  voices.connect(bus);
}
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
  newVoices(0);
  setAudible(!muted);
  for (const e of ['focus', 'pointerdown', 'keydown']) addEventListener(e, claim);
  addEventListener('pagehide', release);
  document.addEventListener('visibilitychange', () => (document.hidden ? release() : claim()));
  setInterval(() => {
    mix();
    if (ctx.state !== 'running' || !ours()) return;
    // Tension builds within a second or two and drains slowly.
    level += (target - level) * (target > level ? 0.045 : 0.018);
    if (nextAt < ctx.currentTime) nextAt = ctx.currentTime + 0.05;   // first run, or back from a hidden tab
    while (nextAt < ctx.currentTime + 0.15) {
      if (step % 16 === 0 && nextTrack !== track) { track = nextTrack; step = 0; newVoices(nextAt); }
      if (musicOn) playStep(ctx, voices, step, nextAt, level, track);
      nextAt += stepSeconds(level, track);
      step++;
    }
  }, 40);
}
