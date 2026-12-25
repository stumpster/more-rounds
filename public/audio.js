// Tiny synth, so there are no sound files to ship.
import { startMusic, setAudible } from './music.js';

let ctx = null;
export let muted = localStorage.getItem('muted') === '1';
export function toggleMute() { muted = !muted; localStorage.setItem('muted', muted ? '1' : '0'); setAudible(!muted); return muted; }
export function unlock() { ctx ??= new AudioContext(); if (ctx.state === 'suspended') ctx.resume(); startMusic(ctx, muted); }

function tone(type, from, to, time, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + time);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + time);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + time);
}
let noiseBuf;
function noise(time, vol, freq) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime;
  s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + time);
  s.connect(f).connect(g).connect(ctx.destination);
  s.start(t, Math.random() * 0.5, time);
}
const SOUNDS = {
  shot: (e) => { noise(0.09, 0.14, 2600); tone('square', 420 - Math.min(250, e.d * 2), 90, 0.1, 0.06); },
  hit: () => { tone('triangle', 260, 70, 0.14, 0.22); noise(0.08, 0.12, 1200); },
  reflect: () => { tone('sine', 880, 1500, 0.2, 0.16); tone('triangle', 1320, 1900, 0.16, 0.08); },
  shield: () => tone('sine', 360, 720, 0.13, 0.09),
  boom: () => { noise(0.4, 0.3, 700); tone('sine', 130, 38, 0.38, 0.28); },
  die: () => { noise(0.5, 0.26, 1500); tone('sawtooth', 340, 45, 0.5, 0.14); },
  pit: () => tone('triangle', 110, 420, 0.24, 0.16),
  roof: () => { tone('triangle', 420, 110, 0.24, 0.16); noise(0.12, 0.12, 3000); },
  hurt: () => { tone('sawtooth', 320, 80, 0.16, 0.14); noise(0.1, 0.16, 2000); },
  ping: () => tone('sine', 700, 1150, 0.09, 0.09),
  bump: () => tone('sine', 240, 900, 0.16, 0.2),
  chain: () => { tone('square', 1900, 1200, 0.05, 0.05); noise(0.05, 0.06, 5000); },
  snap: () => { tone('square', 1500, 200, 0.18, 0.09); noise(0.15, 0.16, 4000); },
  slam: (e) => { const v = Math.min(1, e.d / 900); noise(0.35, 0.34 * v, 500); tone('sine', 95, 35, 0.3, 0.32 * v); },
  freeze: () => { tone('sine', 1800, 500, 0.35, 0.14); noise(0.3, 0.1, 6000); },
  beam: () => { noise(0.4, 0.3, 3000); tone('sawtooth', 900, 60, 0.4, 0.16); },
  mythic: () => [0, 4, 7, 12, 16].forEach((n, i) => setTimeout(() => tone('triangle', 220 * 2 ** (n / 12), 224 * 2 ** (n / 12), 0.9, 0.14), i * 110)),
  whoosh: () => { noise(0.28, 0.22, 2600); tone('sine', 180, 900, 0.22, 0.05); },
  freezeframe: () => { noise(0.12, 0.3, 7000); tone('square', 90, 45, 0.28, 0.16); tone('sine', 70, 40, 0.5, 0.35); },
  smash: () => { noise(0.35, 0.3, 1400); tone('triangle', 170, 45, 0.25, 0.2); },
  press: () => { tone('square', 520, 260, 0.07, 0.1); tone('sine', 780, 1040, 0.22, 0.12); },
  emote: (e) => { const f = [660, 200, 880, 440, 740, 260][e.n] ?? 500; tone('triangle', f, f * (e.n % 2 ? 0.7 : 1.4), 0.16, 0.12); },
  heal: () => tone('sine', 520, 780, 0.18, 0.08),
  revive: () => tone('triangle', 300, 1200, 0.45, 0.16),
  blink: () => tone('sine', 1300, 300, 0.14, 0.1),
};
export function play(e) {
  if (muted || !ctx || ctx.state !== 'running') return;
  SOUNDS[e.k]?.(e);
}
