// Beat engine shared by the beat maker and the embed player: pattern encoding, swing timing, pitched
// triggering and offline rendering. A beat has up to 4 patterns (A-D) of 16 steps; a step is null (off) or a
// pitch in semitones (0 = as recorded). Chop rows play pitched; drum rows ignore pitch.
import { playDrum } from './drumkits.js?v=20261201m';

export const STEPS = 16, NPAT = 4, LETTERS = 'ABCD';
export const blankPat = () => Array(STEPS).fill(null);
export const blankRow = () => Array.from({ length: NPAT }, blankPat);
// one string per row: 16 chars per pattern, '0' off, '1' on at pitch 0, 'a'..'y' = pitch -12..+12
// (old saved beats have just 16 chars of 0/1, which is pattern A)
export function encodeRow(p) {
  return p.map(pat => pat.map(v => v === null ? '0' : v === 0 ? '1' : String.fromCharCode(97 + v + 12)).join('')).join('');
}
export function decodeRow(s) {
  s = String(s || ''); const out = blankRow();
  for (let i = 0; i < Math.min(s.length, STEPS * NPAT); i++) {
    const c = s[i], pat = Math.floor(i / STEPS), st = i % STEPS;
    out[pat][st] = c === '0' ? null : c === '1' ? 0 : (c >= 'a' && c <= 'y') ? c.charCodeAt(0) - 97 - 12 : null;
  }
  return out;
}
export const songOf = s => { const v = String(s || '').toUpperCase().replace(/[^ABCD]/g, '').slice(0, 32); return v ? [...v].map(c => LETTERS.indexOf(c)) : null; };
export const usedPatterns = rows => [0, 1, 2, 3].filter(i => rows.some(r => r.p[i].some(v => v !== null)));

export const stepDur = (bpm, swing, i) => { const s = 60 / bpm / 4; return i % 2 === 0 ? s * (1 + swing) : s * (1 - swing); };
// play one step of one row
export function trigger(c, out, row, t, pitch, drumKit, live, chokes) {
  if (row.kind === 'drum') { playDrum(drumKit, row.id, c, out, t, row.vol); return; }
  if (!row.buf) return;
  if (live && chokes && chokes[row.id]) { try { chokes[row.id].stop(t); } catch {} }
  const s = c.createBufferSource(); s.buffer = row.buf; s.playbackRate.value = Math.pow(2, (pitch || 0) / 12);
  const g = c.createGain(); g.gain.value = row.vol; s.connect(g).connect(out); s.start(t);
  if (live && chokes) chokes[row.id] = s;
}
export function limiter(c) { const l = c.createDynamicsCompressor(); l.threshold.value = -4; l.knee.value = 3; l.ratio.value = 16; l.attack.value = 0.002; l.release.value = 0.12; return l; }
// render a sequence of pattern indexes offline; onlyRow renders one row (stems)
export async function renderSeq({ rows, seq, bpm, swing, master = 0.85, drumKit, sr = 44100, onlyRow = null, limit = true }) {
  let len = 0; for (let i = 0; i < seq.length * STEPS; i++) len += stepDur(bpm, swing, i % STEPS);
  const oc = new OfflineAudioContext(1, Math.ceil((len + 1.5) * sr), sr), g = oc.createGain(); g.gain.value = master;
  if (limit) g.connect(limiter(oc)).connect(oc.destination); else g.connect(oc.destination);
  let t = 0;
  for (let b = 0; b < seq.length; b++) for (let s = 0; s < STEPS; s++) {
    for (const r of onlyRow ? [onlyRow] : rows) { const v = r.p[seq[b]][s]; if (v !== null && !r.mute) trigger(oc, g, r, t, v, drumKit, false); }
    t += stepDur(bpm, swing, s);
  }
  return oc.startRendering();
}
