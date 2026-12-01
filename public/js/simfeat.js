// Sound fingerprints for "Find similar": tone (mel-band shape + brightness), texture (how the bands move),
// harmony (chroma / key), envelope (attack, decay, length) and groove (hits per second).
// Everything runs on 22 kHz mono, at most 30 s per sound.
export const FV = 1;                       // fingerprint version (stored as f[0])
const SRF = 22050, N = 1024, HOP = 512, NMEL = 20, MAXSEC = 30;
const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

// ---------- resampling (cheap box filter + linear) ----------
function resample(x, sr) {
  if (sr === SRF) return x.length > SRF * MAXSEC ? x.slice(0, SRF * MAXSEC) : x;
  const r = sr / SRF, n = Math.min(Math.floor(x.length / r), SRF * MAXSEC), out = new Float32Array(n), w = Math.max(1, Math.round(r));
  for (let i = 0; i < n; i++) { const c = i * r, i0 = Math.floor(c); let s = 0, k = 0; for (let j = 0; j < w && i0 + j < x.length; j++) { s += x[i0 + j]; k++; } out[i] = k ? s / k : 0; }
  return out;
}
export function monoOf(buf) {   // AudioBuffer -> 22 kHz mono
  const C = buf.numberOfChannels, L = Math.min(buf.length, Math.ceil(buf.sampleRate * (MAXSEC + 1))), m = new Float32Array(L);
  for (let c = 0; c < C; c++) { const d = buf.getChannelData(c); for (let i = 0; i < L; i++) m[i] += d[i] / C; }
  return resample(m, buf.sampleRate);
}
export function monoOfPCM(pcm, sr) { const f = new Float32Array(pcm.length); for (let i = 0; i < pcm.length; i++) f[i] = pcm[i] / 32768; return resample(f, sr); }

// ---------- FFT + filterbanks ----------
let WIN = null, MEL = null, PC = null, FREQ = null;
function setup() {
  if (WIN) return;
  WIN = new Float32Array(N); for (let i = 0; i < N; i++) WIN[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  const nb = N / 2 + 1, hz2mel = f => 2595 * Math.log10(1 + f / 700), mel2hz = m => 700 * (10 ** (m / 2595) - 1);
  FREQ = new Float32Array(nb); for (let k = 0; k < nb; k++) FREQ[k] = k * SRF / N;
  const lo = hz2mel(40), hi = hz2mel(10000), pts = Array.from({ length: NMEL + 2 }, (_, i) => mel2hz(lo + (hi - lo) * i / (NMEL + 1)));
  MEL = pts.slice(1, -1).map((c, j) => { const a = pts[j], b = pts[j + 2], w = new Float32Array(nb); for (let k = 0; k < nb; k++) { const f = FREQ[k]; w[k] = f > a && f < b ? (f <= c ? (f - a) / (c - a) : (b - f) / (b - c)) : 0; } return w; });
  PC = new Int8Array(nb).fill(-1); for (let k = 1; k < nb; k++) { const f = FREQ[k]; if (f >= 70 && f <= 4200) PC[k] = ((Math.round(69 + 12 * Math.log2(f / 440)) % 12) + 12) % 12; }
}
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let j = 0; j < len / 2; j++) { const a = i + j, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
}

// ---------- the fingerprint ----------
// layout: [FV, mel shape x20, mel motion x20, chroma x12, logDur, attack, decay, logCentroid, flatness, hitsPerSec, tonal]
export function fingerprint(x) {
  setup();
  const nb = N / 2 + 1, frames = Math.max(1, Math.floor((x.length - N) / HOP) + 1), re = new Float64Array(N), im = new Float64Array(N);
  const logmel = [], energy = new Float32Array(frames), cent = new Float32Array(frames), flat = new Float32Array(frames), chromaF = [];
  for (let t = 0; t < frames; t++) {
    const o = t * HOP; for (let i = 0; i < N; i++) { re[i] = (x[o + i] || 0) * WIN[i]; im[i] = 0; }
    fft(re, im);
    let e = 0, cs = 0, lg = 0; const P = new Float32Array(nb), ch = new Float32Array(12);
    for (let k = 0; k < nb; k++) { const p = re[k] * re[k] + im[k] * im[k]; P[k] = p; e += p; cs += p * FREQ[k]; lg += Math.log(p + 1e-12); if (PC[k] >= 0) ch[PC[k]] += Math.sqrt(p); }
    energy[t] = e; cent[t] = e > 0 ? cs / e : 0; flat[t] = e > 0 ? Math.exp(lg / nb) / (e / nb) : 1; chromaF.push(ch);
    const lm = new Float32Array(NMEL); for (let j = 0; j < NMEL; j++) { let s = 0; const w = MEL[j]; for (let k = 0; k < nb; k++) if (w[k]) s += w[k] * P[k]; lm[j] = 10 * Math.log10(s + 1e-10); }
    logmel.push(lm);
  }
  let emax = 0; for (const e of energy) emax = Math.max(emax, e);
  const loud = [...energy.keys()].filter(t => energy[t] > emax * 1e-3);
  if (!loud.length) loud.push(0);
  // tone: average band shape (loudness removed), texture: how much each band moves
  const mean = new Float32Array(NMEL), sd = new Float32Array(NMEL);
  for (const t of loud) for (let j = 0; j < NMEL; j++) mean[j] += logmel[t][j] / loud.length;
  for (const t of loud) for (let j = 0; j < NMEL; j++) sd[j] += (logmel[t][j] - mean[j]) ** 2 / loud.length;
  const mm = mean.reduce((a, b) => a + b, 0) / NMEL, shape = [...mean].map(v => (v - mm) / 20), motion = [...sd].map(v => Math.sqrt(v) / 10);
  // harmony
  const chroma = new Float32Array(12); for (const t of loud) for (let j = 0; j < 12; j++) chroma[j] += chromaF[t][j] * Math.sqrt(energy[t] / emax);
  const cs = chroma.reduce((a, b) => a + b, 0) || 1; for (let j = 0; j < 12; j++) chroma[j] /= cs;
  let H = 0; for (const p of chroma) if (p > 0) H -= p * Math.log(p); const tonal = Math.max(0, Math.min(1, (1 - H / Math.log(12)) * 4));
  // envelope (energy per frame)
  const frameT = HOP / SRF, env = [...energy].map(e => Math.sqrt(e));
  let pk = 0; env.forEach((v, i) => { if (v > env[pk]) pk = i; });
  let st = 0; while (st < pk && env[st] < env[pk] * 0.1) st++;
  let en = pk; while (en < env.length - 1 && env[en] > env[pk] * 0.1) en++;
  let last = env.length - 1; while (last > 0 && env[last] < env[pk] * 0.03) last--;
  const dur = Math.max(frameT, (last - st + 1) * frameT + N / SRF), attack = Math.max(0, (pk - st) * frameT), decay = Math.max(frameT, (en - pk) * frameT);
  // groove: hits per second = jumps of 6 dB+ in loudness (at least 90 ms apart, and not lost in the quiet)
  let hits = 0, prev = -9;
  for (let t = 0; t < frames; t++) {
    const base = Math.max(env[t - 1] || 0, env[t - 2] || 0, env[pk] * 0.02);
    if (env[t] > env[pk] * 0.12 && env[t] > base * 2 && t - prev > 3) { hits++; prev = t; }
  }
  hits = Math.max(1, hits);
  let cm = 0, fl = 0; for (const t of loud) { cm += cent[t] / loud.length; fl += flat[t] / loud.length; }
  const r3 = v => Math.round(v * 1000) / 1000;
  return [FV, ...shape, ...motion, ...chroma, Math.log2(dur + 0.05), attack, decay, Math.log2(Math.max(50, cm) / 1000), fl, hits / dur, tonal].map(r3);
}

// ---------- reading a fingerprint ----------
export function describe(f) {
  if (!f || f[0] !== FV) return null;
  const chroma = f.slice(41, 53), tonal = f[59], dur = 2 ** f[53] - 0.05, rate = f[58];
  const hits = Math.round(rate * dur), kind = dur < 1.5 && hits < 3 ? 'One-shot' : hits >= 3 && dur >= 1.5 ? 'Loop' : 'Phrase';
  let key = '';
  if (tonal > 0.45 && f[57] < 0.2 && kind === 'One-shot' && Math.max(...chroma) > 0.3) { let m = 0; chroma.forEach((v, i) => { if (v > chroma[m]) m = i; }); key = '≈ ' + NOTES[m]; }
  else if (tonal > 0.45 && f[57] < 0.2) {   // pitched, not noise · Krumhansl–Schmuckler key profiles
    const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
    let best = -2;
    for (let r = 0; r < 12; r++) for (const [prof, q] of [[MAJ, ''], [MIN, 'm']]) { const c = corr(chroma, prof.map((_, i) => prof[(i - r + 12) % 12])); if (c > best) { best = c; key = NOTES[r] + q; } }
  }
  const cHz = 1000 * 2 ** f[56];
  return { dur, kind, hits, key, tonal, bright: cHz > 2500 ? 'Bright' : cHz < 900 ? 'Dark' : 'Warm', noisy: f[57] > 0.25 };
}
function corr(a, b) { const n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n; let num = 0, da = 0, db = 0; for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; } return num / Math.sqrt(da * db || 1); }

// ---------- comparing ----------
export const PRESETS = {
  overall: { tone: 0.38, texture: 0.14, harmony: 0.16, envelope: 0.2, groove: 0.12 },
  tone: { tone: 0.6, texture: 0.25, harmony: 0, envelope: 0.15, groove: 0 },
  harmony: { tone: 0.25, texture: 0.1, harmony: 0.6, envelope: 0.05, groove: 0 },
  groove: { tone: 0.3, texture: 0.1, harmony: 0, envelope: 0.15, groove: 0.45 },
};
const cl = v => Math.max(0, Math.min(1, v));
const rmsd = (a, b, i, j) => { let s = 0; for (let k = i; k < j; k++) s += (a[k] - b[k]) ** 2; return Math.sqrt(s / (j - i)); };
export function compare(a, b, w = PRESETS.overall, anyKey = false) {
  const tone = 0.75 * cl(1 - rmsd(a, b, 1, 21) * 20 / 12) + 0.25 * cl(1 - Math.abs(a[56] - b[56]) / 1.5);
  const texture = 0.8 * cl(1 - rmsd(a, b, 21, 41) * 10 / 6) + 0.2 * cl(1 - Math.abs(a[57] - b[57]) / 0.4);
  let harmony = 0;
  for (let r = 0; r < (anyKey ? 12 : 1); r++) { let dot = 0, na = 0, nb = 0; for (let j = 0; j < 12; j++) { const x = a[41 + j], y = b[41 + ((j + r) % 12)]; dot += x * y; na += x * x; nb += y * y; } harmony = Math.max(harmony, dot / Math.sqrt(na * nb || 1)); }
  harmony = cl((harmony - 0.55) / 0.45);
  const lr = (x, y, s) => cl(1 - Math.abs(Math.log((x + 0.005) / (y + 0.005))) / s);
  const envelope = 0.45 * cl(1 - Math.abs(a[53] - b[53]) / 2.5) + 0.3 * lr(a[54], b[54], 2.5) + 0.25 * lr(a[55], b[55], 2.5);
  const groove = cl(1 - Math.abs(Math.log2((a[58] + 0.3) / (b[58] + 0.3))) / 2);
  // harmony only counts as much as both sounds actually have pitch
  const hw = w.harmony * cl(Math.min(a[59], b[59]) / 0.35), parts = { tone, texture, harmony, envelope, groove };
  const ws = { ...w, harmony: hw }, tot = Object.values(ws).reduce((s, v) => s + v, 0) || 1;
  let score = 0; for (const k in parts) score += parts[k] * ws[k] / tot;
  return { score, parts, used: ws };
}

// ---------- hits inside a longer sample (for "match each hit") ----------
export function hitsOf(x, max = 8) {
  const hop = 256, n = Math.floor(x.length / hop), e = new Float32Array(n);
  for (let k = 0; k < n; k++) { let s = 0; for (let i = k * hop + 1; i < (k + 1) * hop; i++) { const d = x[i] - x[i - 1]; s += d * d; } e[k] = Math.log(1e-9 + s); }
  const nov = new Float32Array(n); let mx = 1e-9; for (let k = 1; k < n; k++) { nov[k] = Math.max(0, e[k] - e[k - 1]); mx = Math.max(mx, nov[k]); }
  let pk = 0; for (let i = 0; i < x.length; i += 8) pk = Math.max(pk, Math.abs(x[i]));
  const out = []; let last = -99;
  for (let k = 2; k < n - 1; k++) {
    if (nov[k] > mx * 0.35 && nov[k] >= nov[k - 1] && nov[k] > nov[k + 1] && k - last > 0.08 * SRF / hop) {
      let lv = 0; for (let i = k * hop; i < Math.min(x.length, (k + 8) * hop); i += 4) lv = Math.max(lv, Math.abs(x[i]));
      if (lv > pk * 0.12) { out.push({ t: k * hop / SRF, s: nov[k] }); last = k; }
    }
  }
  const top = out.sort((a, b) => b.s - a.s).slice(0, max).sort((a, b) => a.t - b.t);
  return top.map((h, i) => ({ a: Math.max(0, h.t - 0.005), b: Math.min(x.length / SRF, top[i + 1] ? top[i + 1].t - 0.005 : h.t + 1.5, h.t + 2) }));
}
export const slice = (x, a, b) => x.subarray(Math.floor(a * SRF), Math.floor(b * SRF));
export const SR_F = SRF;
