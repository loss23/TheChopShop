// Built-in drum kits for the beat maker. Every sound is synthesized with Web Audio nodes (oscillators,
// noise, filters, a waveshaper for grit), so the kits work in a live AudioContext and in the
// OfflineAudioContext used for WAV, stem and MIDI exports, with no sample files to download or license.
// A voice is (ctx, out, time, velocity) => void. Rows share ids across kits (kick, snare, hat…) so a
// pattern carries over when you switch kits.

// ---------- building blocks ----------
const noiseCache = new WeakMap(), curveCache = new Map();
function noise(c) {
  if (noiseCache.has(c)) return noiseCache.get(c);
  const b = c.createBuffer(1, c.sampleRate, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  noiseCache.set(c, b); return b;
}
// exponential envelope into `out`; returns the gain node to connect a source to
function env(c, out, t, peak, decay, attack = 0.002) {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay); g.connect(out); return g;
}
// pitched oscillator with a pitch sweep
function tone(c, out, t, { type = 'sine', f0, f1 = f0, sweep = 0.1, dec = 0.3, vol = 1, att = 0.002, detune = 0 }) {
  const o = c.createOscillator(); o.type = type; o.detune.value = detune;
  o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + sweep);
  o.connect(env(c, out, t, vol, dec, att)); o.start(t); o.stop(t + att + dec + 0.05);
}
// filtered noise burst, optionally with a filter sweep
function hiss(c, out, t, { type = 'highpass', f = 1000, f1 = f, q = 0.7, dec = 0.2, vol = 1, att = 0.002 }) {
  const s = c.createBufferSource(); s.buffer = noise(c); s.playbackRate.value = 0.9 + Math.random() * 0.2;
  const fl = c.createBiquadFilter(); fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f, t); if (f1 !== f) fl.frequency.exponentialRampToValueAtTime(f1, t + dec);
  s.connect(fl).connect(env(c, out, t, vol, dec, att)); s.start(t, Math.random() * 0.5); s.stop(t + att + dec + 0.05);
}
// 808/909-style metal: six detuned square waves through band- and high-pass filters
function metal(c, out, t, { base = 40, dec = 0.06, vol = 1, bp = 10000, hp = 7000 }) {
  const bpf = c.createBiquadFilter(); bpf.type = 'bandpass'; bpf.frequency.value = bp; bpf.Q.value = 0.8;
  const hpf = c.createBiquadFilter(); hpf.type = 'highpass'; hpf.frequency.value = hp;
  bpf.connect(hpf).connect(env(c, out, t, vol, dec));
  for (const r of [2, 3, 4.16, 5.43, 6.79, 8.21]) { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = base * r; o.connect(bpf); o.start(t); o.stop(t + dec + 0.05); }
}
// soft saturation; `color` gives a kit its character (lowpass + drive) and is created per hit
function curve(k) { if (!curveCache.has(k)) { const n = 1025, a = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i * 2 / (n - 1) - 1;   // odd length: silence maps exactly to 0 (no DC offset)
 a[i] = Math.tanh(k * x) / Math.tanh(k); } curveCache.set(k, a); } return curveCache.get(k); }
function colored(c, out, col) {
  if (!col) return out;
  let node = out;
  if (col.lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = col.lp; f.Q.value = 0.5; f.connect(node); node = f; }
  if (col.drive) { const w = c.createWaveShaper(); w.curve = curve(col.drive); w.oversample = '2x'; const g = c.createGain(); g.gain.value = 1 / Math.max(1, col.drive * 0.6); w.connect(g).connect(node); node = w; }
  return node;
}

// extra building blocks for the second batch of kits
function through(c, out, type, f, q = 0.7) { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(out); return b; }
function reese(c, o, t, v, f) { const l = through(c, o, 'lowpass', 900, 1.2); for (const d of [-14, 14]) tone(c, l, t, { type: 'sawtooth', f0: f, dec: 0.9, vol: v * 0.32, att: 0.01, detune: d }); tone(c, o, t, { f0: f / 2, dec: 0.9, vol: v * 0.4, att: 0.01 }); }
// ---------- kits ----------
const K = (id, name, blurb, rows, color) => ({ id, name, blurb, rows, color });
export const KITS = [
  K('classic', 'Chop Shop classic', 'The original all-rounder', [
    ['kick', 'Kick', (c, o, t, v) => tone(c, o, t, { f0: 150, f1: 42, sweep: 0.13, dec: 0.45, vol: v })],
    ['snare', 'Snare', (c, o, t, v) => { hiss(c, o, t, { f: 1300, dec: 0.2, vol: v * 0.75 }); tone(c, o, t, { type: 'triangle', f0: 200, f1: 150, sweep: 0.08, dec: 0.1, vol: v * 0.5 }); }],
    ['clap', 'Clap', (c, o, t, v) => { for (const d of [0, 0.011, 0.023]) hiss(c, o, t + d, { type: 'bandpass', f: 1450, q: 0.9, dec: d === 0.023 ? 0.2 : 0.03, vol: v * 0.6 }); }],
    ['hat', 'Closed hat', (c, o, t, v) => hiss(c, o, t, { f: 7600, dec: 0.05, vol: v * 0.45 })],
    ['ohat', 'Open hat', (c, o, t, v) => hiss(c, o, t, { f: 7200, dec: 0.32, vol: v * 0.4 })],
  ]),
  K('808', '808', 'Long boom kick, snappy snare, cowbell', [
    ['kick', 'Kick', (c, o, t, v) => { tone(c, o, t, { f0: 110, f1: 47, sweep: 0.06, dec: 0.9, vol: v }); tone(c, o, t, { type: 'triangle', f0: 1800, f1: 200, sweep: 0.01, dec: 0.012, vol: v * 0.25 }); }],
    ['snare', 'Snare', (c, o, t, v) => { tone(c, o, t, { type: 'triangle', f0: 238, dec: 0.08, vol: v * 0.45 }); tone(c, o, t, { type: 'triangle', f0: 476, dec: 0.06, vol: v * 0.3 }); hiss(c, o, t, { f: 1800, dec: 0.17, vol: v * 0.7 }); }],
    ['clap', 'Clap', (c, o, t, v) => { for (const d of [0, 0.01, 0.02, 0.03]) hiss(c, o, t + d, { type: 'bandpass', f: 1100, q: 1.1, dec: d === 0.03 ? 0.25 : 0.012, vol: v * 0.65 }); }],
    ['hat', 'Closed hat', (c, o, t, v) => metal(c, o, t, { dec: 0.045, vol: v * 0.5 })],
    ['ohat', 'Open hat', (c, o, t, v) => metal(c, o, t, { dec: 0.38, vol: v * 0.42 })],
    ['rim', 'Rimshot', (c, o, t, v) => { tone(c, o, t, { type: 'triangle', f0: 1700, dec: 0.025, vol: v * 0.6 }); tone(c, o, t, { type: 'triangle', f0: 480, dec: 0.03, vol: v * 0.4 }); }],
    ['tom', 'Tom', (c, o, t, v) => tone(c, o, t, { f0: 180, f1: 120, sweep: 0.2, dec: 0.4, vol: v * 0.85 })],
    ['cowbell', 'Cowbell', (c, o, t, v) => { const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = 900; b.Q.value = 2; b.connect(o); tone(c, b, t, { type: 'square', f0: 540, dec: 0.3, vol: v * 0.5 }); tone(c, b, t, { type: 'square', f0: 800, dec: 0.3, vol: v * 0.5 }); }],
  ]),
  K('909', '909 House', 'Punchy kick, ride and crash', [
    ['kick', 'Kick', (c, o, t, v) => { tone(c, o, t, { f0: 260, f1: 50, sweep: 0.05, dec: 0.38, vol: v * 0.9 }); hiss(c, o, t, { type: 'lowpass', f: 3000, dec: 0.012, vol: v * 0.5 }); }],
    ['snare', 'Snare', (c, o, t, v) => { tone(c, o, t, { type: 'triangle', f0: 190, f1: 170, sweep: 0.05, dec: 0.09, vol: v * 0.5 }); tone(c, o, t, { type: 'triangle', f0: 350, dec: 0.05, vol: v * 0.3 }); hiss(c, o, t, { f: 1000, dec: 0.24, vol: v * 0.8 }); }],
    ['clap', 'Clap', (c, o, t, v) => { for (const d of [0, 0.009, 0.018, 0.027]) hiss(c, o, t + d, { type: 'bandpass', f: 1300, q: 1, dec: d === 0.027 ? 0.18 : 0.01, vol: v * 0.65 }); }],
    ['hat', 'Closed hat', (c, o, t, v) => metal(c, o, t, { base: 46, dec: 0.04, vol: v * 0.5, hp: 8500 })],
    ['ohat', 'Open hat', (c, o, t, v) => metal(c, o, t, { base: 46, dec: 0.28, vol: v * 0.45, hp: 8000 })],
    ['ride', 'Ride', (c, o, t, v) => { metal(c, o, t, { base: 60, dec: 1.1, vol: v * 0.28, bp: 5200, hp: 3500 }); hiss(c, o, t, { f: 6000, dec: 0.6, vol: v * 0.08 }); }],
    ['crash', 'Crash', (c, o, t, v) => { hiss(c, o, t, { f: 4500, f1: 3000, dec: 1.6, vol: v * 0.45 }); metal(c, o, t, { base: 52, dec: 1.2, vol: v * 0.2, bp: 7000, hp: 4000 }); }],
    ['tom', 'Tom', (c, o, t, v) => tone(c, o, t, { f0: 220, f1: 140, sweep: 0.12, dec: 0.3, vol: v * 0.8 })],
  ]),
  K('dusty', 'Dusty boom bap', 'Saturated, filtered, a bit of grit', [
    ['kick', 'Kick', (c, o, t, v) => { tone(c, o, t, { f0: 95, f1: 48, sweep: 0.08, dec: 0.38, vol: v }); hiss(c, o, t, { type: 'lowpass', f: 900, dec: 0.03, vol: v * 0.5 }); }],
    ['snare', 'Snare', (c, o, t, v) => { hiss(c, o, t, { type: 'bandpass', f: 1900, q: 0.6, dec: 0.22, vol: v * 0.95 }); tone(c, o, t, { type: 'triangle', f0: 185, f1: 160, sweep: 0.06, dec: 0.12, vol: v * 0.55 }); }],
    ['rim', 'Rim', (c, o, t, v) => { tone(c, o, t, { type: 'triangle', f0: 1200, dec: 0.03, vol: v * 0.55 }); hiss(c, o, t, { type: 'bandpass', f: 3000, q: 2, dec: 0.02, vol: v * 0.4 }); }],
    ['hat', 'Closed hat', (c, o, t, v) => hiss(c, o, t, { type: 'bandpass', f: 7000, q: 0.9, dec: 0.06, vol: v * 0.55 })],
    ['ohat', 'Open hat', (c, o, t, v) => hiss(c, o, t, { type: 'bandpass', f: 6500, q: 0.8, dec: 0.3, vol: v * 0.45 })],
    ['shaker', 'Shaker', (c, o, t, v) => hiss(c, o, t, { type: 'bandpass', f: 5500, q: 1.2, att: 0.025, dec: 0.07, vol: v * 0.45 })],
    ['tamb', 'Tambourine', (c, o, t, v) => { metal(c, o, t, { base: 75, dec: 0.18, vol: v * 0.25, bp: 9000, hp: 6000 }); for (const d of [0, 0.012, 0.03]) hiss(c, o, t + d, { f: 6500, dec: 0.05, vol: v * 0.25 }); }],
  ], { lp: 7500, drive: 2.2 }),
  K('lofi', 'Lo-fi tape', 'Soft, warm and rolled-off', [
    ['kick', 'Kick', (c, o, t, v) => tone(c, o, t, { f0: 80, f1: 46, sweep: 0.09, dec: 0.32, vol: v * 0.95, att: 0.004 })],
    ['snare', 'Snare', (c, o, t, v) => { hiss(c, o, t, { type: 'bandpass', f: 1500, q: 0.5, dec: 0.18, vol: v * 0.7, att: 0.003 }); tone(c, o, t, { type: 'sine', f0: 210, dec: 0.08, vol: v * 0.35 }); }],
    ['snap', 'Finger snap', (c, o, t, v) => { hiss(c, o, t, { type: 'bandpass', f: 2600, q: 2.5, dec: 0.035, vol: v * 0.8 }); hiss(c, o, t + 0.008, { type: 'bandpass', f: 1800, q: 1.5, dec: 0.06, vol: v * 0.4 }); }],
    ['hat', 'Closed hat', (c, o, t, v) => hiss(c, o, t, { type: 'bandpass', f: 5200, q: 0.8, dec: 0.045, vol: v * 0.4 })],
    ['ohat', 'Open hat', (c, o, t, v) => hiss(c, o, t, { type: 'bandpass', f: 5000, q: 0.7, dec: 0.22, vol: v * 0.3 })],
    ['shaker', 'Shaker', (c, o, t, v) => hiss(c, o, t, { type: 'bandpass', f: 4500, q: 1, att: 0.03, dec: 0.06, vol: v * 0.35 })],
    ['rim', 'Rim', (c, o, t, v) => tone(c, o, t, { type: 'triangle', f0: 900, dec: 0.035, vol: v * 0.45 })],
  ], { lp: 3600, drive: 1.6 }),
  K('trap', 'Trap', '808 sub, crisp snare, tight hats', [
    ['sub', '808 sub', (c, o, t, v) => { tone(c, o, t, { f0: 72, f1: 48, sweep: 0.08, dec: 1.4, vol: v, att: 0.003 }); tone(c, o, t, { type: 'triangle', f0: 96, f1: 48, sweep: 0.08, dec: 0.4, vol: v * 0.25 }); }],
    ['kick', 'Kick', (c, o, t, v) => { tone(c, o, t, { f0: 200, f1: 52, sweep: 0.04, dec: 0.22, vol: v }); hiss(c, o, t, { type: 'lowpass', f: 4000, dec: 0.008, vol: v * 0.45 }); }],
    ['snare', 'Snare', (c, o, t, v) => { hiss(c, o, t, { f: 2400, dec: 0.16, vol: v * 0.72 }); tone(c, o, t, { type: 'triangle', f0: 230, f1: 200, sweep: 0.04, dec: 0.07, vol: v * 0.5 }); }],
    ['clap', 'Clap', (c, o, t, v) => { for (const d of [0, 0.008, 0.016, 0.026]) hiss(c, o, t + d, { type: 'bandpass', f: 1600, q: 1, dec: d === 0.026 ? 0.16 : 0.01, vol: v * 0.7 }); }],
    ['hat', 'Closed hat', (c, o, t, v) => metal(c, o, t, { base: 50, dec: 0.03, vol: v * 0.45, hp: 9000 })],
    ['ohat', 'Open hat', (c, o, t, v) => metal(c, o, t, { base: 50, dec: 0.22, vol: v * 0.4, hp: 8500 })],
    ['rim', 'Rim', (c, o, t, v) => { tone(c, o, t, { type: 'triangle', f0: 1650, dec: 0.02, vol: v * 0.6 }); hiss(c, o, t, { type: 'bandpass', f: 4000, q: 3, dec: 0.015, vol: v * 0.3 }); }],
    ['perc', 'Pluck perc', (c, o, t, v) => { tone(c, o, t, { type: 'square', f0: 880, dec: 0.08, vol: v * 0.25 }); tone(c, o, t, { f0: 1760, dec: 0.05, vol: v * 0.15 }); }],
  ]),
  K('latin', 'Latin percussion', 'Congas, bongo, clave, timbale', [
    ['kick', 'Surdo', (c, o, t, v) => { tone(c, o, t, { f0: 90, f1: 62, sweep: 0.1, dec: 0.55, vol: v }); hiss(c, o, t, { type: 'lowpass', f: 600, dec: 0.04, vol: v * 0.4 }); }],
    ['snare', 'Timbale', (c, o, t, v) => { tone(c, o, t, { type: 'triangle', f0: 620, f1: 560, sweep: 0.1, dec: 0.35, vol: v * 0.5 }); tone(c, o, t, { type: 'triangle', f0: 1240, dec: 0.15, vol: v * 0.2 }); hiss(c, o, t, { type: 'bandpass', f: 3500, dec: 0.05, vol: v * 0.35 }); }],
    ['clap', 'Clap', (c, o, t, v) => { for (const d of [0, 0.013, 0.027]) hiss(c, o, t + d, { type: 'bandpass', f: 1250, q: 0.9, dec: d === 0.027 ? 0.15 : 0.02, vol: v * 0.55 }); }],
    ['hat', 'Shaker', (c, o, t, v) => hiss(c, o, t, { type: 'bandpass', f: 6000, q: 1.3, att: 0.02, dec: 0.06, vol: v * 0.45 })],
    ['ohat', 'Cabasa', (c, o, t, v) => hiss(c, o, t, { f: 7000, att: 0.01, dec: 0.16, vol: v * 0.35 })],
    ['congahi', 'Conga high', (c, o, t, v) => { tone(c, o, t, { f0: 360, f1: 320, sweep: 0.04, dec: 0.2, vol: v * 0.75 }); hiss(c, o, t, { type: 'bandpass', f: 2200, dec: 0.01, vol: v * 0.3 }); }],
    ['congalo', 'Conga low', (c, o, t, v) => { tone(c, o, t, { f0: 240, f1: 210, sweep: 0.05, dec: 0.28, vol: v * 0.8 }); hiss(c, o, t, { type: 'bandpass', f: 1800, dec: 0.01, vol: v * 0.3 }); }],
    ['bongo', 'Bongo', (c, o, t, v) => { tone(c, o, t, { f0: 520, f1: 470, sweep: 0.03, dec: 0.12, vol: v * 0.65 }); hiss(c, o, t, { type: 'bandpass', f: 3000, dec: 0.008, vol: v * 0.3 }); }],
    ['clave', 'Clave', (c, o, t, v) => tone(c, o, t, { f0: 2500, dec: 0.05, vol: v * 0.55 })],
    ['cowbell', 'Cowbell', (c, o, t, v) => { const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = 1000; b.Q.value = 2.5; b.connect(o); tone(c, b, t, { type: 'square', f0: 587, dec: 0.22, vol: v * 0.5 }); tone(c, b, t, { type: 'square', f0: 845, dec: 0.22, vol: v * 0.45 }); }],
  ]),
  K('electro', 'Electro', 'Zaps, blips and machine funk', [
    ['kick', 'Kick', (c, o, t, v) => { tone(c, o, t, { f0: 130, f1: 40, sweep: 0.1, dec: 0.35, vol: v }); tone(c, o, t, { type: 'square', f0: 900, f1: 100, sweep: 0.015, dec: 0.015, vol: v * 0.3 }); }],
    ['snare', 'Zap snare', (c, o, t, v) => { tone(c, o, t, { f0: 1200, f1: 180, sweep: 0.06, dec: 0.12, vol: v * 0.55 }); hiss(c, o, t, { f: 2000, dec: 0.15, vol: v * 0.6 }); }],
    ['clap', 'Clap', (c, o, t, v) => { for (const d of [0, 0.01, 0.02]) hiss(c, o, t + d, { type: 'bandpass', f: 1500, q: 1.2, dec: d === 0.02 ? 0.14 : 0.012, vol: v * 0.65 }); }],
    ['hat', 'Closed hat', (c, o, t, v) => metal(c, o, t, { base: 56, dec: 0.035, vol: v * 0.45, hp: 9500 })],
    ['ohat', 'Open hat', (c, o, t, v) => metal(c, o, t, { base: 56, dec: 0.2, vol: v * 0.4, hp: 9000 })],
    ['zap', 'Zap', (c, o, t, v) => tone(c, o, t, { type: 'sawtooth', f0: 2400, f1: 90, sweep: 0.12, dec: 0.14, vol: v * 0.35 })],
    ['blip', 'Blip', (c, o, t, v) => tone(c, o, t, { type: 'square', f0: 1320, dec: 0.06, vol: v * 0.28 })],
    ['tom', 'Synth tom', (c, o, t, v) => tone(c, o, t, { type: 'triangle', f0: 320, f1: 110, sweep: 0.25, dec: 0.3, vol: v * 0.75 })],
  ]),
  K('afro', 'Afro', 'Shekere, talking drum, log drum, bell', [
    ['kick', 'Kick', (c, o, t, v) => tone(c, o, t, { f0: 120, f1: 50, sweep: 0.07, dec: 0.4, vol: v })],
    ['snare', 'Snare', (c, o, t, v) => { hiss(c, o, t, { type: 'bandpass', f: 2200, q: 0.7, dec: 0.15, vol: v * 0.8 }); tone(c, o, t, { type: 'triangle', f0: 260, dec: 0.07, vol: v * 0.4 }); }],
    ['clap', 'Clap', (c, o, t, v) => { for (const d of [0, 0.012, 0.024]) hiss(c, o, t + d, { type: 'bandpass', f: 1350, q: 1, dec: d === 0.024 ? 0.17 : 0.015, vol: v * 0.6 }); }],
    ['hat', 'Shekere', (c, o, t, v) => { hiss(c, o, t, { type: 'bandpass', f: 4800, q: 1.4, att: 0.012, dec: 0.08, vol: v * 0.5 }); hiss(c, o, t + 0.02, { type: 'bandpass', f: 6500, q: 2, dec: 0.04, vol: v * 0.25 }); }],
    ['ohat', 'Open hat', (c, o, t, v) => hiss(c, o, t, { f: 7000, dec: 0.25, vol: v * 0.35 })],
    ['talk', 'Talking drum', (c, o, t, v) => tone(c, o, t, { f0: 180, f1: 300, sweep: 0.12, dec: 0.32, vol: v * 0.7 })],
    ['log', 'Log drum', (c, o, t, v) => { tone(c, o, t, { f0: 110, f1: 92, sweep: 0.15, dec: 0.6, vol: v * 0.85 }); tone(c, o, t, { type: 'triangle', f0: 220, dec: 0.12, vol: v * 0.3 }); }],
    ['bell', 'Bell', (c, o, t, v) => { tone(c, o, t, { type: 'triangle', f0: 1046, dec: 0.25, vol: v * 0.4 }); tone(c, o, t, { f0: 2790, dec: 0.12, vol: v * 0.18 }); }],
  ]),
  K('drill', 'UK Drill', 'Sliding 808, sharp snare, tight hats', [
    ['sub', '808', (c, o, t, v) => { tone(c, o, t, { f0: 66, f1: 49, sweep: 0.06, dec: 1.2, vol: v, att: 0.003 }); tone(c, o, t, { type: 'triangle', f0: 98, f1: 49, sweep: 0.06, dec: 0.3, vol: v * 0.2 }); }],
    ['slide', '808 slide', (c, o, t, v) => tone(c, o, t, { f0: 44, f1: 66, sweep: 0.22, dec: 0.9, vol: v, att: 0.004 })],
    ['kick', 'Kick', (c, o, t, v) => { tone(c, o, t, { f0: 180, f1: 55, sweep: 0.035, dec: 0.18, vol: v * 0.9 }); hiss(c, o, t, { type: 'lowpass', f: 5000, dec: 0.006, vol: v * 0.4 }); }],
    ['snare', 'Snare', (c, o, t, v) => { hiss(c, o, t, { f: 3000, dec: 0.12, vol: v * 0.75 }); tone(c, o, t, { type: 'triangle', f0: 320, f1: 260, sweep: 0.03, dec: 0.06, vol: v * 0.45 }); }],
    ['hat', 'Closed hat', (c, o, t, v) => metal(c, o, t, { base: 52, dec: 0.025, vol: v * 0.45, hp: 9500 })],
    ['ohat', 'Open hat', (c, o, t, v) => metal(c, o, t, { base: 52, dec: 0.18, vol: v * 0.38, hp: 9000 })],
    ['rim', 'Rim', (c, o, t, v) => { tone(c, o, t, { type: 'triangle', f0: 1900, dec: 0.018, vol: v * 0.55 }); hiss(c, o, t, { type: 'bandpass', f: 4500, q: 3, dec: 0.012, vol: v * 0.3 }); }],
    ['perc', 'Glock perc', (c, o, t, v) => { tone(c, o, t, { f0: 1568, dec: 0.25, vol: v * 0.3 }); tone(c, o, t, { f0: 4390, dec: 0.06, vol: v * 0.1 }); }],
  ]),
  K('jersey', 'Jersey Club', 'Bouncy kick, clap, bed squeak, air horn', [
    ['kick', 'Kick', (c, o, t, v) => { tone(c, o, t, { f0: 160, f1: 50, sweep: 0.05, dec: 0.3, vol: v }); hiss(c, o, t, { type: 'lowpass', f: 3500, dec: 0.01, vol: v * 0.4 }); }],
    ['clap', 'Clap', (c, o, t, v) => { for (const d of [0, 0.008, 0.016, 0.025]) hiss(c, o, t + d, { type: 'bandpass', f: 1500, q: 1.1, dec: d === 0.025 ? 0.15 : 0.01, vol: v * 0.7 }); }],
    ['snare', 'Snare', (c, o, t, v) => { hiss(c, o, t, { f: 1800, dec: 0.14, vol: v * 0.75 }); tone(c, o, t, { type: 'triangle', f0: 210, dec: 0.07, vol: v * 0.4 }); }],
    ['hat', 'Closed hat', (c, o, t, v) => metal(c, o, t, { base: 48, dec: 0.035, vol: v * 0.42, hp: 9000 })],
    ['ohat', 'Open hat', (c, o, t, v) => metal(c, o, t, { base: 48, dec: 0.2, vol: v * 0.38, hp: 8500 })],
    ['squeak', 'Bed squeak', (c, o, t, v) => { tone(c, o, t, { f0: 2100, f1: 2900, sweep: 0.08, dec: 0.09, vol: v * 0.3 }); tone(c, o, t + 0.1, { f0: 2700, f1: 2000, sweep: 0.08, dec: 0.08, vol: v * 0.25 }); }],
    ['horn', 'Air horn', (c, o, t, v) => { const l = through(c, o, 'lowpass', 2600); for (const f of [466, 554, 698]) tone(c, l, t, { type: 'sawtooth', f0: f * 0.97, f1: f, sweep: 0.05, dec: 0.45, vol: v * 0.16, att: 0.01 }); }],
    ['snap', 'Snap', (c, o, t, v) => hiss(c, o, t, { type: 'bandpass', f: 2800, q: 2.5, dec: 0.03, vol: v * 0.8 })],
  ]),
  K('amapiano', 'Amapiano', 'Log drum, shaker, woodblock, soft kick', [
    ['kick', 'Kick', (c, o, t, v) => tone(c, o, t, { f0: 110, f1: 48, sweep: 0.07, dec: 0.35, vol: v * 0.9 })],
    ['log', 'Log drum', (c, o, t, v) => { const l = through(c, o, 'lowpass', 1400, 2); tone(c, l, t, { type: 'sawtooth', f0: 98, f1: 82, sweep: 0.25, dec: 0.55, vol: v * 0.5 }); tone(c, o, t, { f0: 82, dec: 0.6, vol: v * 0.6 }); }],
    ['clap', 'Clap', (c, o, t, v) => { for (const d of [0, 0.012, 0.024]) hiss(c, o, t + d, { type: 'bandpass', f: 1400, q: 1, dec: d === 0.024 ? 0.2 : 0.015, vol: v * 0.55 }); }],
    ['shaker', 'Shaker', (c, o, t, v) => hiss(c, o, t, { type: 'bandpass', f: 6500, q: 1.4, att: 0.018, dec: 0.05, vol: v * 0.42 })],
    ['hat', 'Closed hat', (c, o, t, v) => hiss(c, o, t, { f: 8000, dec: 0.035, vol: v * 0.35 })],
    ['ohat', 'Open hat', (c, o, t, v) => hiss(c, o, t, { f: 7500, dec: 0.2, vol: v * 0.3 })],
    ['wood', 'Woodblock', (c, o, t, v) => { tone(c, o, t, { f0: 1150, dec: 0.05, vol: v * 0.5 }); tone(c, o, t, { f0: 2700, dec: 0.02, vol: v * 0.2 }); }],
    ['congahi', 'Conga', (c, o, t, v) => { tone(c, o, t, { f0: 330, f1: 300, sweep: 0.04, dec: 0.2, vol: v * 0.65 }); hiss(c, o, t, { type: 'bandpass', f: 2000, dec: 0.01, vol: v * 0.25 }); }],
  ]),
  K('phonk', 'Phonk', 'Distorted kick, cowbell melodies, dark hats', [
    ['kick', 'Kick', (c, o, t, v) => { tone(c, o, t, { f0: 150, f1: 45, sweep: 0.06, dec: 0.45, vol: v }); hiss(c, o, t, { type: 'lowpass', f: 2500, dec: 0.015, vol: v * 0.5 }); }],
    ['sub', '808', (c, o, t, v) => tone(c, o, t, { f0: 70, f1: 46, sweep: 0.05, dec: 1.0, vol: v * 0.9 })],
    ['snare', 'Snare', (c, o, t, v) => { hiss(c, o, t, { f: 1600, dec: 0.2, vol: v * 0.8 }); tone(c, o, t, { type: 'triangle', f0: 190, dec: 0.1, vol: v * 0.45 }); }],
    ['clap', 'Clap', (c, o, t, v) => { for (const d of [0, 0.01, 0.02]) hiss(c, o, t + d, { type: 'bandpass', f: 1200, q: 1, dec: d === 0.02 ? 0.2 : 0.012, vol: v * 0.6 }); }],
    ['hat', 'Closed hat', (c, o, t, v) => metal(c, o, t, { base: 44, dec: 0.04, vol: v * 0.4, hp: 8000 })],
    ['ohat', 'Open hat', (c, o, t, v) => metal(c, o, t, { base: 44, dec: 0.3, vol: v * 0.35, hp: 7500 })],
    ['cowbell', 'Cowbell low', (c, o, t, v) => { const b = through(c, o, 'bandpass', 800, 2); tone(c, b, t, { type: 'square', f0: 466, dec: 0.35, vol: v * 0.5 }); tone(c, b, t, { type: 'square', f0: 699, dec: 0.35, vol: v * 0.45 }); }],
    ['cowbellhi', 'Cowbell high', (c, o, t, v) => { const b = through(c, o, 'bandpass', 1100, 2); tone(c, b, t, { type: 'square', f0: 622, dec: 0.3, vol: v * 0.5 }); tone(c, b, t, { type: 'square', f0: 932, dec: 0.3, vol: v * 0.45 }); }],
  ], { lp: 9000, drive: 3 }),
  K('jungle', 'Jungle / DnB', 'Tight kick, ringing snare, ghost notes, reese', [
    ['kick', 'Kick', (c, o, t, v) => { tone(c, o, t, { f0: 190, f1: 55, sweep: 0.03, dec: 0.2, vol: v }); hiss(c, o, t, { type: 'lowpass', f: 4500, dec: 0.008, vol: v * 0.45 }); }],
    ['snare', 'Snare', (c, o, t, v) => { hiss(c, o, t, { type: 'bandpass', f: 2600, q: 0.6, dec: 0.18, vol: v * 0.85 }); tone(c, o, t, { type: 'triangle', f0: 285, f1: 250, sweep: 0.05, dec: 0.16, vol: v * 0.5 }); }],
    ['ghost', 'Ghost snare', (c, o, t, v) => { hiss(c, o, t, { type: 'bandpass', f: 2600, q: 0.6, dec: 0.07, vol: v * 0.35 }); tone(c, o, t, { type: 'triangle', f0: 285, dec: 0.04, vol: v * 0.18 }); }],
    ['hat', 'Closed hat', (c, o, t, v) => hiss(c, o, t, { f: 8000, dec: 0.035, vol: v * 0.4 })],
    ['ohat', 'Open hat', (c, o, t, v) => hiss(c, o, t, { f: 7000, dec: 0.22, vol: v * 0.35 })],
    ['ride', 'Ride', (c, o, t, v) => metal(c, o, t, { base: 62, dec: 0.8, vol: v * 0.25, bp: 5500, hp: 3500 })],
    ['crash', 'Crash', (c, o, t, v) => hiss(c, o, t, { f: 4000, f1: 2500, dec: 1.4, vol: v * 0.42 })],
    ['reese', 'Reese bass', (c, o, t, v) => reese(c, o, t, v, 55)],
  ]),
  K('dub', 'Dub Reggae', 'One-drop rim, echo snare, organ bubble, siren', [
    ['kick', 'Kick', (c, o, t, v) => tone(c, o, t, { f0: 100, f1: 52, sweep: 0.08, dec: 0.45, vol: v })],
    ['rim', 'Rimshot', (c, o, t, v) => { tone(c, o, t, { type: 'triangle', f0: 1350, dec: 0.03, vol: v * 0.55 }); hiss(c, o, t, { type: 'bandpass', f: 2500, q: 2, dec: 0.025, vol: v * 0.35 }); }],
    ['snare', 'Echo snare', (c, o, t, v) => { for (const [d, g] of [[0, 1], [0.27, 0.45], [0.54, 0.22], [0.81, 0.1]]) { hiss(c, o, t + d, { type: 'bandpass', f: 1800, q: 0.7, dec: 0.16, vol: v * 0.7 * g }); tone(c, o, t + d, { type: 'triangle', f0: 200, dec: 0.08, vol: v * 0.35 * g }); } }],
    ['cross', 'Cross-stick', (c, o, t, v) => { tone(c, o, t, { f0: 1700, dec: 0.02, vol: v * 0.45 }); tone(c, o, t, { type: 'triangle', f0: 620, dec: 0.03, vol: v * 0.3 }); }],
    ['hat', 'Closed hat', (c, o, t, v) => hiss(c, o, t, { type: 'bandpass', f: 7500, q: 0.9, dec: 0.05, vol: v * 0.4 })],
    ['ohat', 'Open hat', (c, o, t, v) => hiss(c, o, t, { type: 'bandpass', f: 7000, q: 0.8, dec: 0.28, vol: v * 0.32 })],
    ['bubble', 'Organ bubble', (c, o, t, v) => { for (const f of [262, 330, 392]) tone(c, o, t, { type: 'triangle', f0: f, dec: 0.11, vol: v * 0.22, att: 0.004 }); }],
    ['siren', 'Dub siren', (c, o, t, v) => { for (let i = 0; i < 3; i++) tone(c, o, t + i * 0.32, { type: 'square', f0: 520, f1: 1150, sweep: 0.28, dec: 0.3, vol: v * 0.14 * (1 - i * 0.3), att: 0.005 }); }],
  ], { lp: 9000, drive: 1.3 }),
  K('chip', 'Chiptune', '8-bit kick, noise snare, arps and coins', [
    ['kick', 'Kick', (c, o, t, v) => tone(c, o, t, { type: 'square', f0: 220, f1: 40, sweep: 0.08, dec: 0.14, vol: v * 0.75 })],
    ['snare', 'Snare', (c, o, t, v) => { hiss(c, o, t, { type: 'bandpass', f: 3000, q: 0.4, dec: 0.11, vol: v * 0.7 }); tone(c, o, t, { type: 'square', f0: 330, f1: 110, sweep: 0.05, dec: 0.05, vol: v * 0.2 }); }],
    ['hat', 'Hat', (c, o, t, v) => hiss(c, o, t, { f: 9000, dec: 0.025, vol: v * 0.4 })],
    ['ohat', 'Open hat', (c, o, t, v) => hiss(c, o, t, { f: 8500, dec: 0.14, vol: v * 0.32 })],
    ['arp', 'Arp', (c, o, t, v) => { [523, 659, 784, 1047].forEach((f, i) => tone(c, o, t + i * 0.045, { type: 'square', f0: f, dec: 0.04, vol: v * 0.2 })); }],
    ['bass', 'Bass', (c, o, t, v) => tone(c, o, t, { type: 'triangle', f0: 110, dec: 0.28, vol: v * 0.6, att: 0.003 })],
    ['blip', 'Blip', (c, o, t, v) => tone(c, o, t, { type: 'square', f0: 1568, dec: 0.05, vol: v * 0.22 })],
    ['coin', 'Coin', (c, o, t, v) => { tone(c, o, t, { type: 'square', f0: 988, dec: 0.06, vol: v * 0.22 }); tone(c, o, t + 0.07, { type: 'square', f0: 1319, dec: 0.25, vol: v * 0.22 }); }],
  ]),
  K('jazz', 'Brush Jazz', 'Brushes, ride and bell, feathered kick', [
    ['kick', 'Kick', (c, o, t, v) => { tone(c, o, t, { f0: 90, f1: 60, sweep: 0.06, dec: 0.32, vol: v * 0.75, att: 0.004 }); hiss(c, o, t, { type: 'lowpass', f: 400, dec: 0.03, vol: v * 0.3 }); }],
    ['snare', 'Brush swish', (c, o, t, v) => hiss(c, o, t, { type: 'bandpass', f: 3200, q: 0.5, att: 0.06, dec: 0.22, vol: v * 0.42 })],
    ['tap', 'Brush tap', (c, o, t, v) => { hiss(c, o, t, { type: 'bandpass', f: 2600, q: 0.6, dec: 0.06, vol: v * 0.55 }); tone(c, o, t, { type: 'triangle', f0: 230, dec: 0.05, vol: v * 0.2 }); }],
    ['cross', 'Cross-stick', (c, o, t, v) => { tone(c, o, t, { f0: 1500, dec: 0.02, vol: v * 0.4 }); tone(c, o, t, { type: 'triangle', f0: 560, dec: 0.03, vol: v * 0.3 }); }],
    ['ride', 'Ride', (c, o, t, v) => { metal(c, o, t, { base: 58, dec: 1.3, vol: v * 0.24, bp: 5000, hp: 3000 }); tone(c, o, t, { type: 'triangle', f0: 3100, dec: 0.05, vol: v * 0.08 }); }],
    ['bell', 'Ride bell', (c, o, t, v) => { tone(c, o, t, { type: 'triangle', f0: 2450, dec: 0.7, vol: v * 0.22 }); metal(c, o, t, { base: 70, dec: 0.5, vol: v * 0.15, bp: 6000, hp: 4000 }); }],
    ['hat', 'Foot hat', (c, o, t, v) => { metal(c, o, t, { base: 45, dec: 0.03, vol: v * 0.32, hp: 6000 }); hiss(c, o, t, { type: 'lowpass', f: 900, dec: 0.02, vol: v * 0.15 }); }],
    ['tom', 'Floor tom', (c, o, t, v) => tone(c, o, t, { f0: 120, f1: 95, sweep: 0.2, dec: 0.55, vol: v * 0.7 })],
  ], { lp: 11000, drive: 1.2 }),
].map(k => ({ ...k, rows: k.rows.map(([id, name, play]) => ({ id, name, play })) }));
export const KIT = Object.fromEntries(KITS.map(k => [k.id, k]));
export const DEFAULT_KIT = 'classic';

// play one hit of a drum row through its kit's colour
export function playDrum(kitId, id, c, out, t, v) {
  const k = KIT[kitId] || KIT[DEFAULT_KIT], r = k.rows.find(x => x.id === id);
  if (r) r.play(c, colored(c, out, k.color), t, v);
}
// General MIDI percussion notes for the MIDI export
export const GM = { kick: 36, sub: 35, snare: 38, clap: 39, rim: 37, snap: 37, hat: 42, ohat: 46, tom: 45, ride: 51, crash: 49, cowbell: 56, tamb: 54, shaker: 70, perc: 76, congahi: 63, congalo: 64, bongo: 60, clave: 75, zap: 81, blip: 80, talk: 66, log: 41, bell: 53, slide: 35, squeak: 81, horn: 79, wood: 76, cowbellhi: 56, ghost: 40, reese: 33, cross: 37, siren: 79, bubble: 81, arp: 81, bass: 35, coin: 80, tap: 40 };
