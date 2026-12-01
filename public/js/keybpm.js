// Key and tempo detection for whole tracks or loops (used by the Key & BPM page and the chopper).
// Tempo: spectral-flux onset envelope -> autocorrelation weighted by a tempo prior, refined to 0.1 BPM,
// with half/double-time alternatives. Key: 12-note chroma over the track -> correlation with
// Krumhansl-Schmuckler and Temperley key profiles (both averaged) for all 24 keys.
const SR = 22050;
export const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const CAMELOT_MAJ = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B'];
const CAMELOT_MIN = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A'];

export function monoAt(buf, maxSec = 150) {
  const C = buf.numberOfChannels, r = buf.sampleRate / SR, n = Math.min(Math.floor(buf.length / r), SR * maxSec), out = new Float32Array(n);
  const ch = Array.from({ length: C }, (_, c) => buf.getChannelData(c)), w = Math.max(1, Math.round(r));
  for (let i = 0; i < n; i++) { const i0 = Math.floor(i * r); let s = 0, k = 0; for (let j = 0; j < w && i0 + j < buf.length; j++) { for (let c = 0; c < C; c++) s += ch[c][i0 + j]; k += C; } out[i] = k ? s / k : 0; }
  return out;
}
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let j = 0; j < len / 2; j++) { const a = i + j, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
}
const hann = n => { const w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)); return w; };

// ---------- tempo ----------
export function detectTempo(x) {
  const N = 1024, H = 256, fps = SR / H, frames = Math.floor((x.length - N) / H);
  if (frames < fps * 3) return null;   // need ~3 s
  const win = hann(N), re = new Float64Array(N), im = new Float64Array(N), nb = 40;
  // log-spaced bands 30 Hz - 8 kHz
  const edges = Array.from({ length: nb + 1 }, (_, i) => Math.round(30 * Math.pow(8000 / 30, i / nb) * N / SR));
  let prev = new Float32Array(nb); const onset = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const o = f * H; for (let i = 0; i < N; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; } fft(re, im);
    const cur = new Float32Array(nb);
    for (let b = 0; b < nb; b++) { let s = 0; for (let k = edges[b]; k < Math.max(edges[b] + 1, edges[b + 1]); k++) s += Math.hypot(re[k], im[k]); cur[b] = Math.log1p(100 * s); }
    let fl = 0; for (let b = 0; b < nb; b++) fl += Math.max(0, cur[b] - prev[b]); onset[f] = fl; prev = cur;
  }
  // remove the slow trend, keep the peaks
  const W = Math.round(fps * 0.5), od = new Float32Array(frames); let acc = 0;
  for (let f = 0; f < frames; f++) { acc += onset[f]; if (f >= W) acc -= onset[f - W]; od[f] = Math.max(0, onset[f] - acc / Math.min(f + 1, W)); }
  const lagOf = bpm => 60 * fps / bpm, minLag = Math.floor(lagOf(420)), maxLag = Math.min(frames - 1, Math.ceil(lagOf(50) * 4)), ac = new Float32Array(maxLag + 2);
  for (let l = Math.max(1, minLag - 1); l <= maxLag + 1; l++) { let s = 0; for (let f = l; f < frames; f++) s += od[f] * od[f - l]; ac[l] = s / (frames - l); }
  // score every 0.5 BPM: the beat lag, plus the 8th-note (half) lag and the 2- and 4-beat lags that a real
  // tempo also lines up with, times a broad log-normal prior around 105 BPM
  const at = l => { if (l < 1 || l > maxLag) return 0; const i = Math.floor(l), t = l - i; return (ac[i] || 0) * (1 - t) + (ac[i + 1] || 0) * t; };
  const raw = l => at(l) + 0.6 * at(l / 2) + 0.5 * at(2 * l) + 0.4 * at(4 * l);
  const cands = [];
  for (let bpm = 55; bpm <= 205; bpm += 0.5) { const s = raw(lagOf(bpm)), prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 105) / 1.0, 2)); cands.push({ bpm, s, w: s * prior }); }
  const best = cands.reduce((a, b) => b.w > a.w ? b : a);
  let rb = best.bpm, rs = -1; for (let b = best.bpm - 0.6; b <= best.bpm + 0.6; b += 0.05) { const s = raw(lagOf(b)); if (s > rs) { rs = s; rb = b; } }
  // confidence: how clearly the winner beats the best tempo that isn't simply half/double/2:3 of it
  const related = b => [0.5, 1, 2, 2 / 3, 1.5, 0.75, 4 / 3].some(r => Math.abs(b / (best.bpm * r) - 1) < 0.035);
  const rival = cands.filter(c => !related(c.bpm)).reduce((m, c) => Math.max(m, c.w), 0);
  const conf = Math.max(0, Math.min(1, (1 - rival / (best.w || 1)) * 1.6));
  const bpm = Math.round(rb * 10) / 10, score = b => { const c = cands.find(x => Math.abs(x.bpm - b) < 0.6); return c ? c.w / (best.w || 1) : 0; };
  const alts = [bpm / 2, bpm * 2, bpm * 2 / 3, bpm * 3 / 2].filter(b => b >= 55 && b <= 205).map(b => ({ bpm: Math.round(b * 10) / 10, rel: score(Math.round(b * 2) / 2) })).filter(a => a.rel > 0.35).sort((a, b) => b.rel - a.rel).slice(0, 2);
  return { bpm, confidence: conf, alternatives: alts };
}

// ---------- key ----------
const KS_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], KS_MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const TP_MAJ = [5, 2, 3.5, 2, 4.5, 4, 2, 4.5, 2, 3.5, 1.5, 4], TP_MIN = [5, 2, 3.5, 4.5, 2, 4, 2, 4.5, 3.5, 2, 1.5, 4];
const z = a => { const m = a.reduce((s, v) => s + v, 0) / a.length, sd = Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length) || 1; return a.map(v => (v - m) / sd); };
const PROF = [[z(KS_MAJ), z(KS_MIN)], [z(TP_MAJ), z(TP_MIN)]];
export function chromaOf(x, lo = 55, hi = 2100) {
  const N = 4096, H = 2048, frames = Math.floor((x.length - N) / H), win = hann(N), re = new Float64Array(N), im = new Float64Array(N), chroma = new Float64Array(12);
  const bins = []; for (let k = 1; k < N / 2; k++) { const f = k * SR / N; if (f >= lo && f <= hi) { const midi = 69 + 12 * Math.log2(f / 440), pc = ((Math.round(midi) % 12) + 12) % 12, off = Math.abs(midi - Math.round(midi)); bins.push([k, pc, Math.max(0, 1 - off * 1.6)]); } }
  for (let f = 0; f < frames; f++) {
    const o = f * H; let e = 0; for (let i = 0; i < N; i++) { const v = x[o + i]; re[i] = v * win[i]; im[i] = 0; e += v * v; }
    if (e < 1e-6) continue; fft(re, im);
    const fc = new Float64Array(12); for (const [k, pc, w] of bins) fc[pc] += w * Math.log1p(1000 * Math.hypot(re[k], im[k]) / N);
    const s = fc.reduce((a, b) => a + b, 0) || 1; for (let i = 0; i < 12; i++) chroma[i] += fc[i] / s;   // each frame counts equally
  }
  const s = chroma.reduce((a, b) => a + b, 0) || 1; return Array.from(chroma, v => v / s);
}
export function detectKey(x, chroma = chromaOf(x)) {
  const zc = z(chroma), bass = z(chromaOf(x, 40, 260)), res = [];
  for (let r = 0; r < 12; r++) for (const [mode, mi] of [['major', 0], ['minor', 1]]) {
    let c = 0; for (const p of PROF) { const prof = p[mi]; let s = 0; for (let i = 0; i < 12; i++) s += zc[i] * prof[(i - r + 12) % 12]; c += s / 12; }
    // the bass tends to sit on the tonic: it settles a minor key vs its relative major (same notes)
    res.push({ tonic: r, mode, score: c / PROF.length + 0.12 * bass[r] + 0.04 * bass[(r + 7) % 12] });
  }
  res.sort((a, b) => b.score - a.score);
  const best = res[0], second = res[1], name = k => NOTES[k.tonic] + (k.mode === 'minor' ? 'm' : '');
  // tonality: how strongly the chroma matches any key at all (drums and noise match weakly) and how peaky it is
  const flat = Math.max(...chroma) / (chroma.reduce((a, b) => a + b, 0) / 12), fit = Math.max(0, Math.min(1, (best.score - 0.45) / 0.35));
  const conf = Math.max(0, Math.min(1, (best.score - second.score) * 5 + 0.25)) * fit * Math.max(0, Math.min(1, (flat - 1.15) * 2));
  const rel = best.mode === 'major' ? { tonic: (best.tonic + 9) % 12, mode: 'minor' } : { tonic: (best.tonic + 3) % 12, mode: 'major' };
  return {
    key: name(best), long: `${NOTES[best.tonic]} ${best.mode}`, tonic: best.tonic, mode: best.mode, confidence: conf,
    camelot: (best.mode === 'major' ? CAMELOT_MAJ : CAMELOT_MIN)[best.tonic],
    relative: name(rel), others: res.slice(1, 4).map(k => ({ key: name(k), rel: k.score / (best.score || 1) })), chroma,
  };
}
// keys that mix well (Camelot neighbours: same number other letter, ±1 same letter)
export function compatible(camelot) {
  const n = parseInt(camelot), l = camelot.slice(-1), wrap = v => ((v - 1 + 12) % 12) + 1;
  const codes = [`${n}${l === 'A' ? 'B' : 'A'}`, `${wrap(n + 1)}${l}`, `${wrap(n - 1)}${l}`];
  return codes.map(c => { const i = (c.endsWith('B') ? CAMELOT_MAJ : CAMELOT_MIN).indexOf(c); return { camelot: c, key: NOTES[i] + (c.endsWith('A') ? 'm' : '') }; });
}
export function analyze(buf) {
  const x = monoAt(buf);
  return { duration: buf.duration, tempo: detectTempo(x), key: detectKey(x) };
}
