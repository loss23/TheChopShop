// Chopper: free chops (every pad has its own start and end), chop-as-you-listen, polyphonic pads with
// per-pad sound settings (play mode, choke, pitch, gain, attack/release, filters, reverse), snapping,
// scrub-while-dragging, undo/redo, keyboard + MIDI pads, and kit export with all settings baked in.
import { $, esc, toast, PADC, download } from './core.js?v=20261201m';
import { db, state, needSignIn, doc, setDoc, serverTimestamp } from './fb.js?v=20261201m';
import { ensureProfile } from './profiles.js?v=20261201m';
import { markStep } from './progress.js?v=20261201m';
import { ac, toB64, wav, zip, floatToPCM, SR, MAXS } from './audio.js?v=20261201m';
import { fingerprint as soundPrint, monoOfPCM } from './simfeat.js?v=20261201m';
import { putHandoff } from './handoff.js?v=20261201m';
import { detectKey, monoAt } from './keybpm.js?v=20261201m';

const MAXP = 16;
// 4x4 keyboard like an MPC: bottom row Z X C V = pads 1-4 … top row 1 2 3 4 = pads 13-16
const KEYS = ['z', 'x', 'c', 'v', 'a', 's', 'd', 'f', 'q', 'w', 'e', 'r', '1', '2', '3', '4'];
const MODES = { oneshot: ['One-shot', '▶'], gate: ['Hold', '▮'], loop: ['Loop', '⟳'] };
const defOpts = () => ({ gain: 0, pitch: 0, att: 2, rel: 40, hp: 20, lp: 20000, rev: false, play: 'oneshot', choke: false, keep: true });

let src = null, revBuf = null, mono = null, chops = [], sel = -1, view = [0, 1], cursor = 0, autoMode = 'transient';
let undoSt = [], redoSt = [], nov = null, hopT = 0.005, hitCache = null, fileLabel = '';
const dur = () => src ? src.duration : 1;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmtT = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`;
const snapMode = () => $('#cSnap').value;
const linked = () => $('#cLink').checked;

// ---------- loading ----------
const drop = $('#drop'), file = $('#file'), card = drop.parentElement;
const pick = () => file.click();
drop.addEventListener('click', pick);
drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
$('#newFile').addEventListener('click', pick);
['dragover', 'dragenter'].forEach(t => card.addEventListener(t, e => { e.preventDefault(); drop.classList.add('on'); card.classList.add('dragging'); }));
['dragleave', 'drop'].forEach(t => card.addEventListener(t, () => { drop.classList.remove('on'); card.classList.remove('dragging'); }));
card.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) loadFile(f); });
file.addEventListener('change', () => { if (file.files[0]) loadFile(file.files[0]); file.value = ''; });

export async function loadFile(f) {
  stopAll(); $('#chopper').hidden = false; $('#fileInfo').textContent = 'Decoding…'; $('#acInfo').textContent = '';
  try { src = await ac().decodeAudioData(await f.arrayBuffer()); }
  catch { $('#fileInfo').textContent = 'Couldn’t decode that file. Try WAV or MP3.'; src = null; return; }
  revBuf = null; hitCache = null; bands = null; refFP = null; smartMarks = [];
  const L = src.length, C = src.numberOfChannels; mono = new Float32Array(L);
  for (let ch = 0; ch < C; ch++) { const d = src.getChannelData(ch); for (let i = 0; i < L; i++) mono[i] += d[i] / C; }
  drop.hidden = true; fileLabel = f.name;
  $('#fileInfo').textContent = `${f.name.slice(0, 48)} · ${src.duration.toFixed(2)} s · ${C === 1 ? 'mono' : 'stereo'}`;
  if (!$('#kName').value) $('#kName').value = f.name.replace(/\.[^.]+$/, '').slice(0, 60);
  markStep('chop');
  view = [0, dur()]; cursor = 0; undoSt = []; redoSt = []; analyze();
  const bpm = detectBPM(); if (bpm) { $('#gBpm').value = bpm; if (!$('#kBpm').value) $('#kBpm').value = String(Math.round(bpm)); }
  ovBase = null; autoChop();
  // key, for the kit form (and the file line)
  setTimeout(() => { try { const k = detectKey(monoAt(src, 90)); if (k.confidence >= 0.3) { if (!$('#kKey').value) $('#kKey').value = k.key; $('#fileInfo').textContent += ` · key ${k.long} (${k.camelot})`; } } catch (e) { console.warn(e); } }, 50);
}

// ---------- analysis: onset novelty (high-passed energy flux) ----------
function analyze() {
  const sr = src.sampleRate, hop = Math.max(64, Math.round(sr * 0.005)); hopT = hop / sr;
  const n = Math.floor(mono.length / hop), le = new Float32Array(n);
  for (let k = 0; k < n; k++) { let e = 0; const s = k * hop; for (let i = s + 1; i < s + hop; i++) { const d = mono[i] - mono[i - 1]; e += d * d; } le[k] = Math.log(1e-9 + e / hop); }
  nov = new Float32Array(n); let mx = 1e-9;
  for (let k = 1; k < n; k++) { nov[k] = Math.max(0, le[k] - le[k - 1]); if (nov[k] > mx) mx = nov[k]; }
  for (let k = 0; k < n; k++) nov[k] /= mx;
  const loud = new Float32Array(n); let lmax = 0;
  for (let k = 0; k < n; k++) { let p = 0; const s = k * hop; for (let i = s; i < s + hop; i += 4) p = Math.max(p, Math.abs(mono[i])); loud[k] = p; lmax = Math.max(lmax, p); }
  for (let k = 0; k < n; k++) if (loud[k] < lmax * 0.02) nov[k] = 0;
}
function peaks(sens, minGap = 0.05, cv = nov) {
  const n = cv.length, W = 25, delta = 0.32 * (1 - sens / 100) + 0.015, gap = Math.round(minGap / hopT), out = [];
  let sum = 0; const avg = new Float32Array(n);
  for (let k = 0; k < n; k++) { sum += cv[k]; if (k >= W) sum -= cv[k - W]; avg[k] = sum / Math.min(k + 1, W); }
  let last = -1e9;
  for (let k = 1; k < n - 1; k++) {
    if (cv[k] >= cv[k - 1] && cv[k] > cv[k + 1] && cv[k] > avg[k] + delta && cv[k] > 0.04) {
      if (k - last < gap) { if (out.length && cv[k] > out[out.length - 1].s) { out[out.length - 1] = { t: k * hopT, s: cv[k] }; last = k; } continue; }
      out.push({ t: k * hopT, s: cv[k] }); last = k;
    }
  }
  return out;
}
const hits = () => hitCache || (hitCache = nov ? peaks(70) : []);
function detectBPM() {
  if (!nov || dur() < 2) return 0;
  const n = Math.min(nov.length, Math.round(40 / hopT)), m = nov.subarray(0, n); let mean = 0; for (const v of m) mean += v; mean /= n;
  const lo = Math.round(60 / 180 / hopT), hi = Math.round(60 / 65 / hopT); let best = 0, bl = 0;
  for (let l = lo; l <= hi; l++) { let r = 0; for (let k = 0; k + l < n; k++) r += (m[k] - mean) * (m[k + l] - mean); r /= (n - l); if (r > best) { best = r; bl = l; } }
  if (!bl) return 0; let bpm = 60 / (bl * hopT); while (bpm < 78) bpm *= 2; while (bpm > 160) bpm /= 2; return Math.round(bpm * 10) / 10;
}
const zeroSnap = t => {
  if (!mono || snapMode() === 'off') return t;
  const sr = src.sampleRate, c = Math.round(t * sr), R = Math.round(sr * 0.003); let best = c, bd = 1e9;
  for (let i = Math.max(1, c - R); i < Math.min(mono.length, c + R); i++) if ((mono[i - 1] <= 0) !== (mono[i] <= 0) && Math.abs(i - c) < bd) { bd = Math.abs(i - c); best = i; }
  return best / sr;
};
// magnetic snap while dragging: to hits or the beat grid within ~10 px, then to a zero crossing
function snap(t, tolPx = 10) {
  const m = snapMode(), tol = tolPx / wv.clientWidth * (view[1] - view[0]);
  if (m === 'hit') { let best = null, bd = tol; for (const h of hits()) { const d = Math.abs(h.t - 0.004 - t); if (d < bd) { bd = d; best = h.t - 0.004; } } if (best !== null) t = best; }
  if (m === 'grid') {
    const bpm = +$('#gBpm').value;
    if (bpm >= 50 && bpm <= 220) { const step = 60 / bpm * (+$('#cGrid').value), first = hits()[0] ? hits()[0].t - 0.004 : 0, g = first + Math.round((t - first) / step) * step; if (Math.abs(g - t) < tol) t = g; }
  }
  return clamp(zeroSnap(t), 0, dur());
}
const level = (a, b) => { const sr = src.sampleRate, s = Math.floor(a * sr), e = Math.min(mono.length, Math.floor(b * sr)); let p = 0; for (let i = s; i < e; i += 2) p = Math.max(p, Math.abs(mono[i])); return p; };

// ---------- undo / redo ----------
const snapState = () => JSON.stringify({ chops, sel });
function pushUndo() { undoSt.push(snapState()); if (undoSt.length > 80) undoSt.shift(); redoSt = []; }
function restore(s) { const o = JSON.parse(s); chops = o.chops; sel = o.sel; render(); }
function undo() { const s = undoSt.pop(); if (!s) { toast('Nothing to undo'); return; } redoSt.push(snapState()); restore(s); }
function redo() { const s = redoSt.pop(); if (!s) { toast('Nothing to redo'); return; } undoSt.push(snapState()); restore(s); }

// ---------- auto-chop (makes back-to-back chops) ----------
function setFromCuts(list) {
  pushUndo();
  const d = dur();
  let c = [...new Set(list.map(t => +zeroSnap(t).toFixed(5)))].filter(t => t > 0.02 && t < d - 0.02).sort((a, b) => a - b);
  const lead = c.length > 0 && level(0, c[0]) < 0.003;   // silence before the first hit isn't a chop
  c = c.slice(0, MAXP - (lead ? 0 : 1));
  const edges = lead ? [...c, d] : [0, ...c, d];
  chops = edges.slice(0, -1).map((a, i) => ({ s: a, e: edges[i + 1], o: { ...defOpts(), keep: level(a, edges[i + 1]) > 0.003 } })).slice(0, MAXP);
  sel = Math.max(0, chops.findIndex(x => x.o.keep)); render();
}
function autoChop() {
  if (!src) return; if (autoMode === 'smart') { smartChop(); return; }
  smartMarks = []; const d = dur(); let list = [], info = '';
  if (autoMode === 'transient') {
    const max = +$('#maxS').value, p = peaks(+$('#sens').value), cand = p.filter(x => x.t > 0.03 && x.t < d - 0.03);
    const lead = cand.length && level(0, cand[0].t - 0.004) < 0.003 ? cand[0] : null;
    list = [...(lead ? [lead] : []), ...cand.filter(x => x !== lead).sort((a, b) => b.s - a.s).slice(0, max - (lead ? 0 : 1))].map(x => x.t - 0.004);
    info = `${p.length} hits found` + (cand.length > max ? ` · kept the ${max} strongest` : '');
  } else if (autoMode === 'grid') {
    const bpm = +$('#gBpm').value;
    if (!(bpm >= 50 && bpm <= 220)) { $('#acInfo').textContent = ' · Enter a BPM (or press Detect) for the beat grid.'; return; }
    const step = 60 / bpm * (+$('#gDiv').value), first = $('#gAlign').checked ? ((peaks(60)[0] || { t: 0 }).t - 0.004) : 0;
    if (first > 0.03) list.push(first);
    for (let t = Math.max(0, first) + step; t < d - 0.03 && list.length < MAXP; t += step) list.push(t);
    info = `Grid at ${bpm} BPM`;
  } else if (autoMode === 'equal') { const n = +$('#nSlices').value; for (let i = 1; i < n; i++) list.push(d * i / n); info = `${n} equal chops`; }
  else if (autoMode === 'silence') {
    const sr = src.sampleRate, hop = Math.round(sr * 0.01), thr = Math.pow(10, +$('#thr').value / 20), gapF = Math.round(+$('#gap').value / 10);
    let quiet = 0, starts = [];
    for (let k = 0; k * hop < mono.length; k++) { let p = 0; const s = k * hop; for (let i = s; i < Math.min(mono.length, s + hop); i++) p = Math.max(p, Math.abs(mono[i])); if (p < thr) quiet++; else { if (quiet >= gapF && k > 0) starts.push({ t: k * 0.01 - 0.005, g: quiet }); quiet = 0; } }
    if (starts.length > MAXP - 1) starts = starts.sort((a, b) => b.g - a.g).slice(0, MAXP - 1);
    list = starts.map(x => x.t); info = `${list.length + 1} sounds found`;
  }
  setFromCuts(list);
  $('#acInfo').textContent = ' · ' + info + (chops.some(c => !c.o.keep) ? ' · silent chops left out of the kit' : '');
}

// ---------- Smart chop: band analysis, drum-type detection, sound matching, beat lock ----------
let bands = null, refFP = null, refLabel = '', smartMarks = [];
const MARKC = { kick: '#ff5a3d', snare: '#e8a628', hat: '#7fd1c7', any: '#fff7e8', match: '#fff7e8' };
const CUT = [120, 400, 1500, 4000, 9000];   // 6 bands: sub/kick · body · mids · snap · hats · air
function analyzeBands() {
  if (bands) return bands;
  const sr = src.sampleRate, hop = Math.max(64, Math.round(sr * 0.005)), n = Math.floor(mono.length / hop);
  const a = CUT.map(f => 1 - Math.exp(-2 * Math.PI * f / sr)), s1 = new Float64Array(5), s2 = new Float64Array(5);
  const E = Array.from({ length: 6 }, () => new Float32Array(n));
  let i = 0;
  for (let k = 0; k < n; k++) {
    let e0 = 0, e1 = 0, e2 = 0, e3 = 0, e4 = 0, e5 = 0;
    for (const end = i + hop; i < end; i++) {
      const x = mono[i];
      for (let j = 0; j < 5; j++) { s1[j] += a[j] * (x - s1[j]); s2[j] += a[j] * (s1[j] - s2[j]); }
      const b0 = s2[0], b1 = s2[1] - s2[0], b2 = s2[2] - s2[1], b3 = s2[3] - s2[2], b4 = s2[4] - s2[3], b5 = x - s2[4];
      e0 += b0 * b0; e1 += b1 * b1; e2 += b2 * b2; e3 += b3 * b3; e4 += b4 * b4; e5 += b5 * b5;
    }
    E[0][k] = e0; E[1][k] = e1; E[2][k] = e2; E[3][k] = e3; E[4][k] = e4; E[5][k] = e5;
  }
  // how sharply each band jumps up (onset strength per band); quiet bands are ignored
  const R = E.map(e => {
    let mx = 0; for (const v of e) if (v > mx) mx = v;
    const gate = mx * 1e-4 + 1e-12, r = new Float32Array(n);
    for (let k = 3; k < n; k++) { if (e[k] < gate) continue; r[k] = Math.max(0, Math.log((e[k] + gate) / ((e[k - 1] + e[k - 2] + e[k - 3]) / 3 + gate))); }
    return r;
  });
  bands = { E, R, n, curves: {} };
  return bands;
}
// each drum type = a weighted mix of band onsets, minus the bands that would mean it's something else
const W = { all: [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1]], kick: [[0, 1], [1, 0.7], [2, -0.45], [4, -0.3], [5, -0.2]], snare: [[2, 1], [3, 0.7], [1, 0.3], [0, -0.5]], hat: [[4, 1], [5, 1], [2, -0.5], [0, -0.4]] };
function classCurve(c) {
  const B = analyzeBands(); if (B.curves[c]) return B.curves[c];
  const out = new Float32Array(B.n); let mx = 1e-9;
  for (let k = 0; k < B.n; k++) { let v = 0; for (const [b, w] of W[c]) v += w * B.R[b][k]; out[k] = v > 0 ? v : 0; if (out[k] > mx) mx = out[k]; }
  for (let k = 0; k < B.n; k++) out[k] /= mx;
  return (B.curves[c] = out);
}
// second opinion: where did the hit's NEW energy land? (stops a snare's low body counting as a kick, or a hat as a snare)
function verify(c, h, sens) {
  const f = fingerprint(h.t), p = f.p, loose = (sens - 50) / 500;   // sensitivity 100 loosens every test by 0.1
  if (c === 'kick') return p[0] + p[1] >= 0.5 - loose && p[4] + p[5] < 0.2 + loose && p[0] + 0.5 * p[1] >= p[2];   // low end, no noisy top
  if (c === 'snare') return p[1] + p[2] + p[3] >= 0.18 - loose && p[4] + p[5] >= 0.15 - loose / 2 && p[0] < 0.35 + loose;   // body + noisy top
  if (c === 'hat') return p[4] + p[5] >= 0.08 - loose / 4 || p[0] + p[1] > 0.5;   // hats under a kick still count
  return true;
}
// attacks from both detectors: high-passed energy flux (great for drums) + all-band rise (catches mid/low sounds under noise)
function onsets(sens, gap) {
  const all = [...peaks(sens, gap), ...peaks(sens, gap, classCurve('all'))].sort((a, b) => a.t - b.t), out = [];
  for (const h of all) { const l = out[out.length - 1]; if (l && h.t - l.t < 0.02) { if (h.s > l.s) out[out.length - 1] = { t: Math.min(l.t, h.t), s: h.s }; } else out.push(h); }
  return out;
}
// a band's energy peaks a little after the attack (e.g. a kick's sub), so look back up to 90 ms for the real attack:
// the nearest one that passes the drum check wins
function classHits(c, sens) {
  const gen = peaks(85, 0.02), out = [];
  for (const h of peaks(Math.min(88, sens + 15), 0.06, classCurve(c))) {
    const near = gen.filter(g => g.t >= h.t - 0.09 && g.t <= h.t + 0.02).sort((a, b) => Math.abs(a.t - h.t) - Math.abs(b.t - h.t));
    const hit = near.find(g => verify(c, g, sens)) || (verify(c, h, sens) ? h : null);
    if (hit && (!out.length || hit.t - out[out.length - 1].t > 0.03)) out.push({ t: hit.t, s: h.s });
  }
  return out;
}
// fingerprint = how the NEW energy at a hit spreads over the 6 bands, plus how fast it dies away
function fingerprint(t) {
  const { E, n } = analyzeBands(), k = clamp(Math.round(t / hopT), 0, n - 1), p = [0, 0, 0, 0, 0, 0]; let tot = 0, a = 0, b = 0;
  for (let j = 0; j < 6; j++) {
    let post = 0, pre = 0, np = 0; for (let q = k; q < Math.min(n, k + 10); q++) post += E[j][q]; for (let q = Math.max(0, k - 8); q < k - 1; q++) { pre += E[j][q]; np++; }
    post /= 10; pre /= Math.max(1, np); p[j] = Math.max(post - pre, post * 0.05); tot += p[j];
    for (let q = k; q < Math.min(n, k + 10); q++) a += E[j][q]; for (let q = k + 10; q < Math.min(n, k + 30); q++) b += E[j][q];
  }
  for (let j = 0; j < 6; j++) p[j] /= tot || 1;
  return { p, d: a ? Math.min(1, b / (2 * a)) : 0 };
}
// half shape-overlap (loud bands), half log-shares (so a quiet band that's missing still counts, e.g. a snare's body vs a hat)
function similarity(x, y) {
  let bc = 0, lg = 0;
  for (let j = 0; j < 6; j++) { bc += Math.sqrt(x.p[j] * y.p[j]); lg += Math.abs(Math.log10(x.p[j] + 0.02) - Math.log10(y.p[j] + 0.02)); }
  return clamp(0.5 * (1 - Math.sqrt(Math.max(0, 1 - bc))) + 0.5 * Math.max(0, 1 - lg / 6 / 0.6) - 0.1 * Math.abs(x.d - y.d), 0, 1);
}
function useAsRef(i) {
  const c = chops[i]; if (!c) return false;
  const all = onsets(85, 0.02), atStart = all.filter(g => Math.abs(g.t - c.s) <= 0.04).sort((a, b) => Math.abs(a.t - c.s) - Math.abs(b.t - c.s))[0];
  const gen = atStart;   // the hit the pad starts on (or the pad's start itself)
  refFP = fingerprint(gen ? gen.t : c.s); refFP.len = c.e - c.s; refLabel = `pad ${i + 1}`; return true;
}
function beatLock(list, div) {
  const bpm = +$('#gBpm').value; if (!(bpm >= 50 && bpm <= 220) || !list.length) return null;
  const beat = 60 / bpm, base = beat * Math.min(div, 1), step = beat * div;
  let cx = 0, cy = 0; for (const h of list) { const ph = 2 * Math.PI * (h.t % base) / base; cx += h.s * Math.cos(ph); cy += h.s * Math.sin(ph); }
  let off = Math.atan2(cy, cx) / (2 * Math.PI) * base; if (off < 0) off += base;
  const tol = Math.max(0.02, Math.min(base, step) * 0.12), near = (t, o, st) => { const sl = Math.round((t - o) / st); return Math.abs(t - o - sl * st) <= tol ? sl : null; };
  if (div > 1) {   // bars: pick which beat is the downbeat (the one with the most weight on it)
    let best = off, bw = -1;
    for (let k = 0; k < div; k++) { const o = off + k * base; let w = 0; for (const h of list) if (near(h.t, o, step) !== null) w += h.s; if (w > bw * 1.08 || (w > bw * 0.92 && near(list[0].t, o, step) !== null)) { bw = Math.max(bw, w); best = o; } }
    off = best;
  }
  const slots = new Map();
  for (const h of list) { const sl = near(h.t, off, step); if (sl === null) continue; const cur = slots.get(sl); if (!cur || h.s > cur.s) slots.set(sl, h); }
  return [...slots.values()].sort((a, b) => a.t - b.t);
}
function fadeEnd(t) {
  const { E, n } = analyzeBands(), k0 = clamp(Math.round(t / hopT), 0, n - 1), tot = k => E[0][k] + E[1][k] + E[2][k] + E[3][k] + E[4][k] + E[5][k];
  let pk = 0, k = k0; for (; k < Math.min(n, k0 + 12); k++) pk = Math.max(pk, tot(k));
  for (; k < Math.min(n, k0 + Math.round(3 / hopT)); k++) if (tot(k) < pk * 1e-3) break;
  return Math.max(t + 0.03, k * hopT);
}
const NAMES = { any: ['hit', 'hits'], kick: ['kick', 'kicks'], snare: ['snare', 'snares'], hat: ['hi-hat', 'hi-hats'], match: ['match', 'matches'] };
function smartUI() {
  const what = $('#smWhat').value;
  $('#smSimWrap').hidden = what !== 'match'; $('#smSensWrap').hidden = what === 'match'; $('#smRef').hidden = what !== 'match';
  if (what === 'match' && !refFP && chops[sel]) useAsRef(sel);
  $('#smRef').textContent = chops[sel] ? `Use pad ${sel + 1} as the sound` : 'Use the selected pad as the sound';
  if (src && what !== 'match') {   // show how many of each drum the file has at this sensitivity
    const sens = +$('#smSens').value;
    for (const o of $('#smWhat').options) if (W[o.value]) o.textContent = o.textContent.replace(/ \(\d+\)$/, '') + ` (${classHits(o.value, sens).length})`;
  }
}
function smartChop() {
  analyzeBands();
  const what = $('#smWhat').value, sens = +$('#smSens').value, max = +$('#smMax').value, every = +$('#smEvery').value, lock = +$('#smBeat').value, lenM = $('#smLen').value, note = [];
  let pool;
  if (what === 'match') {
    if (!refFP) { smartMarks = []; render(); $('#acInfo').textContent = ' · Select a pad holding just the sound you want (drag across one hit), then press “Use pad as the sound”.'; return; }
    const th = +$('#smSim').value / 100;
    const cand = onsets(90, 0.04).map(h => ({ t: h.t, s: h.s, m: similarity(fingerprint(h.t), refFP) }));
    // skip bumps in the tail of a matching sound that's still ringing (scaled to the length of the pad you picked)
    const ring = clamp(refFP.len * 0.6, 0.1, 0.25);
    pool = cand.filter((h, i) => h.m >= th && !cand.some((g, j) => j < i && h.t - g.t < ring && g.m >= th - 0.05)).map(h => ({ t: h.t, s: h.m }));
    note.push(`${pool.length} hits sound like ${refLabel}`);
  } else {
    pool = what === 'any' ? peaks(sens) : classHits(what, sens);
    note.push(`${pool.length} ${NAMES[what][pool.length === 1 ? 0 : 1]} found`);
  }
  const all = pool;
  if (lock) {
    const l = beatLock(pool, lock);
    if (!l) note.push('enter a BPM in Beat grid to lock to the beat');
    else { pool = l; note.push(`${pool.length} on the ${{ 1: 'beat', 0.5: '1/8 grid', 0.25: '1/16 grid', 4: 'downbeat' }[lock]} at ${$('#gBpm').value} BPM`); }
  }
  const seq = pool.filter((h, i) => i % every === 0);
  let chosen = $('#smPick').value === 'strong' ? [...seq].sort((a, b) => b.s - a.s).slice(0, max).sort((a, b) => a.t - b.t)
    : (seq.filter(h => h.t >= cursor - 0.01).length ? seq.filter(h => h.t >= cursor - 0.01) : seq).slice(0, max);
  const bpm = +$('#gBpm').value, beat = bpm >= 50 ? 60 / bpm : 0.5, anyHits = hits();
  const items = chosen.map(h => {
    const s = zeroSnap(Math.max(0, h.t - 0.004)); let e;
    if (lenM === 'beat') e = s + beat; else if (lenM === 'bar') e = s + beat * 4; else if (lenM === 'fade') e = fadeEnd(h.t);
    else if (lenM === 'any') { const nx = anyHits.find(x => x.t > h.t + 0.03); e = nx ? nx.t - 0.004 : s + beat; }
    else { const nx = seq.find(x => x.t > h.t + 0.03); e = nx ? nx.t - 0.004 : Math.min(dur(), s + beat * every); }
    return { s, e: zeroSnap(clamp(e, s + 0.02, dur())) };
  });
  const used = new Set(chosen);
  smartMarks = all.map(h => ({ t: h.t, c: what, used: used.has(h) || chosen.some(c => Math.abs(c.t - h.t) < 0.002) }));
  if (!items.length) { render(); $('#acInfo').textContent = ' · ' + note.join(' · ') + ' · nothing to chop. Try a higher sensitivity' + (lock ? ' or turn off Lock to the beat' : '') + '.'; return; }
  pushUndo();
  chops = items.map(x => ({ s: x.s, e: x.e, o: defOpts() })); sel = 0; render();
  if (chosen.length < seq.length) note.push(`chopped ${chosen.length}${$('#smPick').value === 'strong' ? ' strongest' : cursor > 0.01 ? ' from the cursor' : ''}`);
  $('#acInfo').textContent = ' · ' + note.join(' · ');
}
['smWhat', 'smSens', 'smSim', 'smMax', 'smEvery', 'smBeat', 'smLen', 'smPick'].forEach(id => {
  const el = $('#' + id);
  el.addEventListener(el.type === 'range' ? 'input' : 'change', () => {
    if (id === 'smSens') $('#smSensV').textContent = el.value; if (id === 'smSim') $('#smSimV').textContent = el.value + '%';
    if (id === 'smWhat' || id === 'smSens') smartUI();
    el.type === 'range' ? autoSoon() : autoChop();
  });
});
$('#smRef').addEventListener('click', () => { if (!useAsRef(sel)) { toast('Select or make a pad with the sound first'); return; } toast(`Listening for sounds like ${refLabel}`); smartUI(); autoChop(); });
document.querySelectorAll('.seg [data-mode]').forEach(b => b.addEventListener('click', () => {
  autoMode = b.dataset.mode;
  if (autoMode === 'smart') smartUI();
  document.querySelectorAll('.seg [data-mode]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  document.querySelectorAll('.acset').forEach(s => { s.hidden = s.dataset.for !== autoMode; });
  autoChop();
}));
let acT = 0; const autoSoon = () => { clearTimeout(acT); acT = setTimeout(autoChop, 180); };
$('#sens').addEventListener('input', e => { $('#sensV').textContent = e.target.value; autoSoon(); });
$('#thr').addEventListener('input', e => { $('#thrV').textContent = e.target.value + ' dB'; autoSoon(); });
['maxS', 'gDiv', 'gAlign', 'nSlices', 'gap', 'gBpm'].forEach(id => $('#' + id).addEventListener('change', autoChop));
$('#detect').addEventListener('click', () => { const b = detectBPM(); if (b) { $('#gBpm').value = b; toast(`Detected about ${b} BPM`); autoChop(); } else toast('Couldn’t find a steady tempo. Type the BPM in.'); });

// ---------- editing ----------
function addChop(s, e, o = defOpts()) {
  if (chops.length >= MAXP) { toast('All 16 pads are full. Delete a chop first.'); return -1; }
  s = clamp(s, 0, dur() - 0.01); e = clamp(e, s + 0.01, dur());
  chops.push({ s, e, o: { ...o } }); return chops.length - 1;
}
const nextStartAfter = t => Math.min(dur(), ...chops.map(c => c.s).filter(s => s > t + 0.005));
const nextHitAfter = t => { const h = hits().find(x => x.t - 0.004 > t + 0.05); return h ? h.t - 0.004 : null; };
function newChopAt(t) {
  pushUndo();
  const s = snap(t), beat = +$('#gBpm').value >= 50 ? 60 / +$('#gBpm').value : 0.5;
  const e = Math.min(nextStartAfter(s), nextHitAfter(s) ?? Infinity, s + beat * 2, dur());
  const i = addChop(s, e);
  if (i < 0) { undoSt.pop(); return; }
  sel = i; render(); trigger(i);
}
function deleteChop(i) {
  if (!chops[i]) return; pushUndo(); release(i, true); chops.splice(i, 1);
  sel = chops.length ? Math.min(i, chops.length - 1) : -1; render();
  toast('Chop deleted. Ctrl+Z brings it back.');
}
function duplicate(i) { const c = chops[i]; if (!c) return; pushUndo(); const j = addChop(c.s, c.e, c.o); if (j < 0) { undoSt.pop(); return; } sel = j; render(); }
function splitChop(i) {
  const c = chops[i]; if (!c) return;
  const inside = hits().filter(h => h.t - 0.004 > c.s + 0.03 && h.t - 0.004 < c.e - 0.03).sort((a, b) => b.s - a.s)[0];
  const t = zeroSnap(inside ? inside.t - 0.004 : (c.s + c.e) / 2);
  if (chops.length >= MAXP) { toast('All 16 pads are full'); return; }
  pushUndo(); const old = c.e; c.e = t; const j = addChop(t, old, c.o); sel = j; render();
}
function nudge(i, edge, ms) {
  const c = chops[i]; if (!c) return; pushUndo();
  if (edge === 's') { const v = clamp(c.s + ms / 1000, 0, c.e - 0.01); moveLinked(c, 's', v); }
  else { const v = clamp(c.e + ms / 1000, c.s + 0.01, dur()); moveLinked(c, 'e', v); }
  render();
}
// moving an edge also moves a neighbour's edge that touches it (when "Link touching edges" is on)
function moveLinked(c, edge, v) {
  const old = c[edge];
  if (linked()) for (const n of chops) {
    if (n === c) continue;
    if (edge === 's' && Math.abs(n.e - old) < 0.002) n.e = clamp(v, n.s + 0.01, dur());
    if (edge === 'e' && Math.abs(n.s - old) < 0.002) n.s = clamp(v, 0, n.e - 0.01);
  }
  c[edge] = v;
}

// ---------- audio engine (polyphonic) ----------
let master = null; const voices = new Set();
const out = () => { const c = ac(); if (!master) { master = c.createGain(); master.gain.value = +$('#cVol').value; master.connect(c.destination); } return master; };
const reversed = () => {
  if (revBuf) return revBuf;
  revBuf = ac().createBuffer(src.numberOfChannels, src.length, src.sampleRate);
  for (let ch = 0; ch < src.numberOfChannels; ch++) { const a = src.getChannelData(ch), b = revBuf.getChannelData(ch); for (let i = 0, n = a.length; i < n; i++) b[i] = a[n - 1 - i]; }
  return revBuf;
};
function trigger(i, vel = 1) {
  const ch = chops[i]; if (!ch || !src) return;
  const c = ac(); c.resume && c.resume();
  const o = ch.o;
  for (const v of voices) if (!v.stopping && v.i !== 'T' && ($('#cMono').checked || v.i === i || (o.choke && chops[v.i]?.o.choke))) fade(v, 0.012);
  const s = c.createBufferSource(), rate = Math.pow(2, o.pitch / 12), d = Math.max(0.01, ch.e - ch.s), off = o.rev ? src.duration - ch.e : ch.s;
  s.buffer = o.rev ? reversed() : src; s.playbackRate.value = rate;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = o.hp;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = o.lp;
  const g = c.createGain(), peak = Math.pow(10, o.gain / 20) * vel, t0 = c.currentTime + 0.004, att = Math.max(0.001, o.att / 1000);
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(peak, t0 + att);
  s.connect(hp).connect(lp).connect(g).connect(out());
  const loop = o.play === 'loop';
  if (loop) { s.loop = true; s.loopStart = off; s.loopEnd = off + d; s.start(t0, off); }
  else {
    s.start(t0, off, d);
    const end = t0 + d / rate, rl = Math.min(o.rel / 1000, d / rate * 0.5);
    g.gain.setValueAtTime(peak, Math.max(t0 + att, end - rl)); g.gain.linearRampToValueAtTime(0, end);
  }
  const v = { i, s, g, hp, lp, t0, rate, off, d, loop, rev: o.rev, stopping: false };
  voices.add(v);
  s.onended = () => { voices.delete(v); if (!voices.size) tick(); };
  kick();
}
function fade(v, sec) {
  const c = ac(), t = c.currentTime; v.stopping = true;
  v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(v.g.gain.value, t); v.g.gain.linearRampToValueAtTime(0, t + sec);
  try { v.s.stop(t + sec + 0.02); } catch {}
}
function release(i, force = false) {
  for (const v of voices) if (v.i === i && !v.stopping) {
    const m = chops[i]?.o.play;
    if (force || m === 'gate' || m === 'loop') fade(v, Math.max(0.005, (chops[i]?.o.rel || 30) / 1000));
  }
}
function stopAll() { for (const v of voices) fade(v, 0.02); tapOpen = -1; updateTransport(false); }
// live updates while you move the sliders
function retune(i) { const o = chops[i]?.o; if (!o) return; const t = ac().currentTime; for (const v of voices) if (v.i === i && !v.stopping) { v.s.playbackRate.setTargetAtTime(Math.pow(2, o.pitch / 12), t, 0.02); v.hp.frequency.setTargetAtTime(o.hp, t, 0.02); v.lp.frequency.setTargetAtTime(o.lp, t, 0.02); } }

// full-sample transport: listen from the cursor and chop as you go
let tapOpen = -1;
function playFrom(t = cursor) {
  if (!src) return;
  for (const v of voices) if (v.i === 'T') fade(v, 0.02);
  const c = ac(); c.resume && c.resume();
  const s = c.createBufferSource(), g = c.createGain(); s.buffer = src; s.connect(g).connect(out());
  const t0 = c.currentTime + 0.01; s.start(t0, t);
  const v = { i: 'T', s, g, t0, rate: 1, off: t, d: dur() - t, loop: false, rev: false, stopping: false };
  voices.add(v); s.onended = () => { voices.delete(v); tapOpen = -1; updateTransport(false); tick(); };
  updateTransport(true); kick();
}
const transport = () => [...voices].find(v => v.i === 'T' && !v.stopping);
function updateTransport(on) { $('#cPlay').textContent = on ? '■ Stop' : '▶ Play from cursor'; $('#cPlay').classList.toggle('alt', !on); $('#cTap').disabled = !src; }
function tapChop() {
  if (!src) return;
  const T = transport();
  const t = T ? posOf(T) : cursor;
  if (!T) { newChopAt(t); return; }
  if (chops.length >= MAXP) { toast('All 16 pads are full'); return; }
  pushUndo();
  const s = snapMode() === 'off' ? t : snap(t, 14);
  if (tapOpen >= 0 && chops[tapOpen]) chops[tapOpen].e = Math.max(chops[tapOpen].s + 0.01, s);   // the previous tap ends here
  const i = addChop(s, Math.min(dur(), nextStartAfter(s), s + 4));
  tapOpen = i; sel = i; render();
  flashPad(i);
}
const posOf = v => { const el = (ac().currentTime - v.t0) * v.rate; if (el < 0) return v.rev ? src.duration - v.off : v.off; const p = v.loop ? v.off + (el % v.d) : v.off + Math.min(el, v.d); return v.rev ? src.duration - p : p; };

// ---------- drawing ----------
const wv = $('#wave'), wc = $('#waveC'), ov = $('#ov'), oc = $('#ovC');
let base = null, baseKey = '', ovBase = null, hover = null, hoverX = -1, raf = 0, drag = null;
const tx = t => (t - view[0]) / (view[1] - view[0]) * wv.clientWidth;
const xt = x => view[0] + x / wv.clientWidth * (view[1] - view[0]);
function drawBase(W, H) {
  const key = [W, H, view[0], view[1], JSON.stringify(chops), sel, hover && `${hover.i}${hover.edge}`, snapMode(), $('#gBpm').value, $('#cGrid').value, autoMode, smartMarks.length].join('|');
  if (base && baseKey === key) return base; baseKey = key;
  const dpr = devicePixelRatio || 1; base = base || document.createElement('canvas'); base.width = W * dpr; base.height = H * dpr;
  const g = base.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const WH = H - 18, mid = WH / 2;
  g.fillStyle = '#24150b'; g.fillRect(0, 0, W, H);
  // beat grid
  if (snapMode() === 'grid' && +$('#gBpm').value >= 50) {
    const step = 60 / +$('#gBpm').value * (+$('#cGrid').value), first = hits()[0] ? hits()[0].t - 0.004 : 0;
    if ((view[1] - view[0]) / step < W / 4) { g.fillStyle = 'rgba(255,247,232,.07)'; for (let t = first + Math.ceil((view[0] - first) / step) * step; t < view[1]; t += step) g.fillRect(tx(t), 0, 1, WH); }
  }
  // chops (lanes at the top show overlaps)
  chops.forEach((c, i) => {
    const x0 = tx(c.s), x1 = tx(c.e); if (x1 < 0 || x0 > W) return;
    g.fillStyle = PADC[i % 8] + (i === sel ? '50' : c.o.keep ? '22' : '0c'); g.fillRect(x0, 0, x1 - x0, WH);
    g.fillStyle = PADC[i % 8]; g.fillRect(x0, 24 + (i % 4) * 5, x1 - x0, 3);
    if (!c.o.keep) { g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, WH); g.clip(); g.strokeStyle = 'rgba(255,255,255,.07)'; for (let x = x0 - WH; x < x1; x += 10) { g.beginPath(); g.moveTo(x, WH); g.lineTo(x + WH, 0); g.stroke(); } g.restore(); }
  });
  // waveform
  const sr = src.sampleRate, spp = (view[1] - view[0]) * sr / W; g.fillStyle = '#f1e6cf';
  for (let x = 0; x < W; x++) {
    const s = Math.floor(view[0] * sr + x * spp), e = Math.min(mono.length, Math.floor(s + Math.max(1, spp))); if (s >= mono.length) break;
    const st = Math.max(1, Math.floor((e - s) / 256)); let lo = 0, hi = 0;
    for (let i = s; i < e; i += st) { const v = mono[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    g.fillRect(x, mid - hi * mid * 0.92, 1, Math.max(1, (hi - lo) * mid * 0.92));
  }
  // edges: every chop's start; the selected chop gets two handles
  if (autoMode === 'smart') for (const m of smartMarks) {   // what Smart chop found: kick / snare / hat / match
    const x = tx(m.t); if (x < -6 || x > W + 6) continue;
    g.fillStyle = MARKC[m.c] || '#fff7e8'; g.globalAlpha = m.used ? 1 : 0.45;
    g.beginPath(); g.moveTo(x, WH - 12); g.lineTo(x - 5, WH - 2); g.lineTo(x + 5, WH - 2); g.fill(); g.globalAlpha = 1;
  }
  g.font = '20px VT323, monospace';
  chops.forEach((c, i) => {
    const x = tx(c.s); if (x < -40 || x > W + 4) return;
    g.fillStyle = PADC[i % 8]; g.fillRect(x - 1, 0, 2, WH);
    g.fillStyle = c.o.keep ? '#fff7e8' : '#7a5a3e'; g.fillText(String(i + 1) + (c.o.rev ? '◀' : '') + (c.o.play === 'loop' ? '⟳' : ''), x + 5, 18);
  });
  if (chops[sel]) {
    const c = chops[sel], col = PADC[sel % 8];
    for (const edge of ['s', 'e']) {
      const x = tx(c[edge]); if (x < -10 || x > W + 10) continue;
      const hot = hover && hover.i === sel && hover.edge === edge;
      g.fillStyle = hot ? '#fff7e8' : col; g.fillRect(x - (hot ? 2 : 1.5), 0, hot ? 4 : 3, WH);
      g.beginPath();
      if (edge === 's') { g.moveTo(x, WH - 30); g.lineTo(x + 14, WH - 22); g.lineTo(x, WH - 14); }
      else { g.moveTo(x, WH - 30); g.lineTo(x - 14, WH - 22); g.lineTo(x, WH - 14); }
      g.fill();
    }
    g.strokeStyle = col; g.lineWidth = 2; g.strokeRect(tx(c.s) + 1, 1, tx(c.e) - tx(c.s) - 2, WH - 2);
  }
  // ruler
  g.fillStyle = '#1a0f07'; g.fillRect(0, WH, W, 18); g.fillStyle = '#c9a27a'; g.font = '15px VT323, monospace';
  const span = view[1] - view[0], steps = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60], step = steps.find(s => span / s < W / 70) || 60;
  for (let t = Math.ceil(view[0] / step) * step; t < view[1]; t += step) { const x = tx(t); g.fillRect(x, WH, 1, 4); g.fillText(step < 1 ? t.toFixed(2) : t.toFixed(0) + 's', x + 3, H - 3); }
  return base;
}
function draw() {
  if (!src || !wv.clientWidth) return;
  const W = wv.clientWidth, H = wv.clientHeight, dpr = devicePixelRatio || 1;
  if (wc.width !== W * dpr || wc.height !== H * dpr) { wc.width = W * dpr; wc.height = H * dpr; }
  const g = wc.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(drawBase(W, H), 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const WH = H - 18;
  // cursor (where "Play from cursor" starts)
  const cx = tx(cursor); if (cx >= 0 && cx <= W) { g.fillStyle = 'rgba(232,166,40,.9)'; g.fillRect(cx - 0.5, 0, 1, WH); g.beginPath(); g.moveTo(cx - 6, 0); g.lineTo(cx + 6, 0); g.lineTo(cx, 8); g.fill(); }
  // playheads, one per sounding voice
  for (const v of voices) { const x = tx(posOf(v)); if (x >= 0 && x <= W) { g.fillStyle = v.i === 'T' ? '#fff7e8' : '#ff5a3d'; g.fillRect(x - 1, 0, 2, WH); } }
  if (drag && drag.kind === 'sweep' && drag.moved) { const a = tx(Math.min(drag.t0, drag.t1)), b = tx(Math.max(drag.t0, drag.t1)); g.fillStyle = 'rgba(255,247,232,.16)'; g.fillRect(a, 0, b - a, WH); g.strokeStyle = '#fff7e8'; g.setLineDash([4, 4]); g.strokeRect(a + 0.5, 0.5, b - a - 1, WH - 1); g.setLineDash([]); }
  if (hoverX >= 0 && !hover && !drag) { g.fillStyle = 'rgba(255,247,232,.22)'; g.fillRect(hoverX, 0, 1, WH); }
  drawOverview();
  paintPads();
}
function drawOverview() {
  const W = ov.clientWidth, H = ov.clientHeight, dpr = devicePixelRatio || 1; if (!W) return;
  if (!ovBase) {
    ovBase = document.createElement('canvas'); ovBase.width = W * dpr; ovBase.height = H * dpr;
    const g = ovBase.getContext('2d'); g.scale(dpr, dpr); g.fillStyle = '#1a0f07'; g.fillRect(0, 0, W, H); g.fillStyle = '#8a6a4c';
    const spp = mono.length / W; for (let x = 0; x < W; x++) { const s = Math.floor(x * spp), e = Math.floor(s + spp), st = Math.max(1, Math.floor(spp / 128)); let p = 0; for (let i = s; i < e; i += st) p = Math.max(p, Math.abs(mono[i])); g.fillRect(x, H / 2 - p * H * 0.45, 1, Math.max(1, p * H * 0.9)); }
  }
  if (oc.width !== W * dpr) { oc.width = W * dpr; oc.height = H * dpr; }
  const g = oc.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(ovBase, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  chops.forEach((c, i) => { g.fillStyle = PADC[i % 8] + '88'; g.fillRect(c.s / dur() * W, 0, Math.max(1, (c.e - c.s) / dur() * W), 3); });
  const x0 = view[0] / dur() * W, x1 = view[1] / dur() * W; g.strokeStyle = '#fff7e8'; g.lineWidth = 1.5; g.strokeRect(x0 + 0.75, 0.75, Math.max(4, x1 - x0) - 1.5, H - 1.5);
  g.fillStyle = 'rgba(255,247,232,.08)'; g.fillRect(x0, 0, x1 - x0, H);
  for (const v of voices) { g.fillStyle = '#ff5a3d'; g.fillRect(posOf(v) / dur() * W, 0, 1.5, H); }
}
function tick() { draw(); raf = (voices.size || animating) ? requestAnimationFrame(tick) : 0; }
const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };
new ResizeObserver(() => { ovBase = null; base = null; draw(); }).observe(wv);

// ---------- zoom / pan (eased) ----------
let target = null, animating = false;
function viewTo(v0, v1) {
  const d = dur(), span = clamp(v1 - v0, Math.min(0.03, d), d); v0 = clamp(v0, 0, d - span);
  target = [v0, v0 + span];
  if (!animating) { animating = true; const step = () => { const k = 0.32; view = [view[0] + (target[0] - view[0]) * k, view[1] + (target[1] - view[1]) * k]; if (Math.abs(view[0] - target[0]) + Math.abs(view[1] - target[1]) < (target[1] - target[0]) * 0.002) { view = target; animating = false; draw(); return; } draw(); requestAnimationFrame(step); }; requestAnimationFrame(step); }
}
function zoom(f, center) { const t = target && animating ? target : view, span = (t[1] - t[0]) * f, c = center ?? (t[0] + t[1]) / 2, r = (c - t[0]) / (t[1] - t[0]); viewTo(c - span * r, c - span * r + span); }
const pan = dt => { const t = target && animating ? target : view; viewTo(t[0] + dt, t[1] + dt); };
const fitSel = () => { const c = chops[sel]; if (!c) return; const pad = (c.e - c.s) * 0.15 + 0.02; viewTo(c.s - pad, c.e + pad); };
$('#zIn').addEventListener('click', () => zoom(0.5));
$('#zOut').addEventListener('click', () => zoom(2));
$('#zFit').addEventListener('click', () => viewTo(0, dur()));
$('#zSel').addEventListener('click', fitSel);
wv.addEventListener('wheel', e => {
  if (!src) return; const r = wv.getBoundingClientRect();
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.004), xt(e.clientX - r.left)); }
  else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); pan((e.deltaX || e.deltaY) / wv.clientWidth * (view[1] - view[0])); }
}, { passive: false });
const ovMove = e => { const r = ov.getBoundingClientRect(), t = (e.clientX - r.left) / r.width * dur(), span = view[1] - view[0]; view = [clamp(t - span / 2, 0, dur() - span), 0]; view[1] = view[0] + span; target = null; draw(); };
ov.addEventListener('pointerdown', e => { if (!src) return; ov.setPointerCapture(e.pointerId); ovMove(e); ov.onpointermove = ovMove; ov.onpointerup = () => { ov.onpointermove = null; }; });

// ---------- waveform mouse/touch editing ----------
function edgeAt(x) {
  const order = chops[sel] ? [sel, ...chops.keys()].filter((v, k, a) => a.indexOf(v) === k) : [...chops.keys()];
  for (const i of order) { const c = chops[i]; if (Math.abs(tx(c.s) - x) < 7) return { i, edge: 's' }; if (i === sel && Math.abs(tx(c.e) - x) < 7) return { i, edge: 'e' }; }
  return null;
}
const chopAt = t => { let best = -1, bl = Infinity; chops.forEach((c, i) => { if (t >= c.s && t <= c.e && c.e - c.s < bl) { bl = c.e - c.s; best = i; } }); if (chops[sel] && t >= chops[sel].s && t <= chops[sel].e) return sel; return best; };
let lastScrub = 0;
function scrub(t) {
  const now = performance.now(); if (now - lastScrub < 55 || !src) return; lastScrub = now;
  const c = ac(), s = c.createBufferSource(), g = c.createGain(); s.buffer = src; s.connect(g).connect(out());
  const t0 = c.currentTime; g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.7, t0 + 0.005); g.gain.setValueAtTime(0.7, t0 + 0.05); g.gain.linearRampToValueAtTime(0, t0 + 0.07);
  s.start(t0, clamp(t, 0, dur() - 0.08), 0.08);
}
wv.addEventListener('pointerdown', e => {
  if (!src || e.button === 2) return;
  const r = wv.getBoundingClientRect(), x = e.clientX - r.left, t = xt(x), hit = edgeAt(x);
  wv.focus({ preventScroll: true }); wv.setPointerCapture(e.pointerId);
  if (hit) { pushUndo(); sel = hit.i; drag = { kind: 'edge', i: hit.i, edge: hit.edge, moved: false }; render(); return; }
  const i = chopAt(t);
  if (i >= 0 && e.shiftKey) { pushUndo(); sel = i; drag = { kind: 'slip', i, t0: t, s0: chops[i].s, e0: chops[i].e, moved: false }; render(); return; }
  if (i >= 0) { sel = i; drag = { kind: 'pad', i }; render(); trigger(i); return; }
  drag = { kind: 'sweep', t0: snap(t), t1: t, moved: false, x0: x };
});
wv.addEventListener('pointermove', e => {
  if (!src) return;
  const r = wv.getBoundingClientRect(), x = e.clientX - r.left, t = clamp(xt(x), 0, dur());
  if (drag?.kind === 'edge') {
    const c = chops[drag.i], v = snap(t);
    if (drag.edge === 's') moveLinked(c, 's', clamp(v, 0, c.e - 0.01)); else moveLinked(c, 'e', clamp(v, c.s + 0.01, dur()));
    drag.moved = true; base = null; scrub(c[drag.edge]); draw(); renderInspector(true); return;
  }
  if (drag?.kind === 'slip') {
    const c = chops[drag.i], len = drag.e0 - drag.s0, s = clamp(snap(drag.s0 + (t - drag.t0)), 0, dur() - len);
    c.s = s; c.e = s + len; drag.moved = true; base = null; draw(); renderInspector(true); return;
  }
  if (drag?.kind === 'sweep') { drag.t1 = t; if (Math.abs(x - drag.x0) > 4) drag.moved = true; draw(); return; }
  const h = edgeAt(x);
  if ((h && `${h.i}${h.edge}`) !== (hover && `${hover.i}${hover.edge}`)) { hover = h; base = null; }
  wv.style.cursor = h ? 'ew-resize' : chopAt(t) >= 0 ? (e.shiftKey ? 'grab' : 'pointer') : 'crosshair';
  hoverX = x; draw();
});
function endDrag() {
  if (!drag) return;
  const d = drag; drag = null;
  if (d.kind === 'edge' || d.kind === 'slip') { if (!d.moved) undoSt.pop(); else render(); return; }
  if (d.kind === 'pad') { release(d.i); return; }
  if (d.kind === 'sweep') {
    if (d.moved) { pushUndo(); const a = Math.min(d.t0, snap(d.t1)), b = Math.max(d.t0, snap(d.t1)); const i = addChop(a, Math.max(b, a + 0.01)); if (i < 0) { undoSt.pop(); draw(); return; } sel = i; render(); trigger(i); }
    else { cursor = d.t0; draw(); if (transport()) playFrom(cursor); }
  }
}
wv.addEventListener('pointerup', endDrag);
wv.addEventListener('pointercancel', endDrag);
wv.addEventListener('pointerleave', () => { hoverX = -1; if (!drag && hover) { hover = null; base = null; } draw(); });
wv.addEventListener('dblclick', e => { if (!src) return; const r = wv.getBoundingClientRect(), t = xt(e.clientX - r.left); if (chopAt(t) < 0 && !edgeAt(e.clientX - r.left)) newChopAt(t); });
wv.addEventListener('contextmenu', e => { if (!src) return; const r = wv.getBoundingClientRect(), i = chopAt(xt(e.clientX - r.left)); if (i >= 0) { e.preventDefault(); deleteChop(i); } });

// ---------- pads ----------
const ORDER = [12, 13, 14, 15, 8, 9, 10, 11, 4, 5, 6, 7, 0, 1, 2, 3];   // 4x4 with pad 1 bottom-left, like an MPC
function renderPads() {
  $('#pads').innerHTML = ORDER.map(i => {
    const c = chops[i];
    if (!c) return `<button type="button" class="pad vacant" data-i="${i}" aria-label="Empty pad ${i + 1}"><b>${i + 1}</b><small>${i === chops.length ? (transport() ? 'tap to chop' : 'empty') : ''}</small><kbd>${KEYS[i].toUpperCase()}</kbd></button>`;
    const [label, icon] = MODES[c.o.play];
    return `<button type="button" class="pad ${c.o.keep ? '' : 'off'} ${i === sel ? 'sel' : ''}" data-i="${i}" style="--pc:${PADC[i % 8]}" aria-label="Pad ${i + 1}, ${label}${c.o.keep ? '' : ', left out of the kit'}" aria-pressed="${i === sel}">
      <b>${i + 1}</b><span class="picons">${icon}${c.o.rev ? '◀' : ''}${c.o.choke ? '⊘' : ''}${c.o.pitch ? `<em>${c.o.pitch > 0 ? '+' : ''}${c.o.pitch}</em>` : ''}</span>
      <small>${(c.e - c.s).toFixed(2)} s</small><kbd>${KEYS[i].toUpperCase()}</kbd><i class="pprog"></i></button>`;
  }).join('');
}
const flashPad = i => { const p = $(`#pads .pad[data-i="${i}"]`); if (p) { p.classList.remove('hit'); void p.offsetWidth; p.classList.add('hit'); } };
function paintPads() {
  const live = new Map();
  for (const v of voices) if (v.i !== 'T' && !v.stopping) { const c = chops[v.i]; if (c) live.set(v.i, clamp((posOf(v) - c.s) / Math.max(0.001, c.e - c.s), 0, 1)); }
  document.querySelectorAll('#pads .pad[data-i]').forEach(p => {
    const i = +p.dataset.i, on = live.has(i); p.classList.toggle('live', on);
    const bar = p.querySelector('.pprog'); if (bar) bar.style.transform = `scaleX(${on ? (chops[i]?.o.rev ? 1 - live.get(i) : live.get(i)) : 0})`;
  });
}
const padDown = new Map();
$('#pads').addEventListener('pointerdown', e => {
  const p = e.target.closest('.pad'); if (!p || !src) return;
  e.preventDefault(); const i = +p.dataset.i;
  if (!chops[i]) { if (transport()) tapChop(); else if (i === chops.length) newChopAt(cursor); return; }
  sel = i; trigger(i); flashPad(i); padDown.set(e.pointerId, i);
  renderInspector(); renderPadsSel();
  const up = ev => { if (ev.pointerId !== e.pointerId) return; release(padDown.get(e.pointerId)); padDown.delete(e.pointerId); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
});
function renderPadsSel() { document.querySelectorAll('#pads .pad[data-i]').forEach(p => { const on = +p.dataset.i === sel; p.classList.toggle('sel', on); p.setAttribute('aria-pressed', String(on)); }); base = null; draw(); }

// ---------- pad editor ----------
const logPos = (v, lo, hi) => Math.round(Math.log(v / lo) / Math.log(hi / lo) * 1000);
const logVal = (p, lo, hi) => Math.round(lo * Math.pow(hi / lo, p / 1000));
const hz = v => v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + ' kHz' : v + ' Hz';
const SLIDERS = [
  ['pitch', 'Pitch', -24, 24, 0.1, v => `${v > 0 ? '+' : ''}${v} st`],
  ['gain', 'Gain', -24, 12, 0.5, v => `${v > 0 ? '+' : ''}${v} dB`],
  ['att', 'Attack', 0, 500, 1, v => `${v} ms`],
  ['rel', 'Release', 5, 2000, 5, v => `${v} ms`],
  ['hp', 'Low cut', 20, 2000, 'log', hz],
  ['lp', 'High cut', 300, 20000, 'log', hz],
];
function renderInspector(numbersOnly = false) {
  const c = chops[sel], box = $('#insp');
  if (!c) { box.innerHTML = `<p class="note" style="margin:0">${src ? 'Pick a pad, or drag across the waveform to make a chop.' : ''}</p>`; return; }
  if (numbersOnly && box.dataset.sel === String(sel)) {
    box.querySelector('#iS').value = c.s.toFixed(3); box.querySelector('#iE').value = c.e.toFixed(3); box.querySelector('#iLen').textContent = `${(c.e - c.s).toFixed(3)} s`; return;
  }
  box.dataset.sel = String(sel);
  const o = c.o, kept = chops.filter(x => x.o.keep).length;
  box.innerHTML = `<div class="itop"><h3><span class="pswatch" style="background:${PADC[sel % 8]}"></span>Pad ${sel + 1} <span class="note">key ${KEYS[sel].toUpperCase()} · ${kept} of ${chops.length} pads go in the kit</span></h3>
    <div class="row"><button class="btn sm" type="button" data-ia="play">▶ Play</button><button class="btn alt sm" type="button" data-ia="fit">Zoom to chop</button><button class="btn alt sm" type="button" data-ia="dup">Duplicate</button><button class="btn alt sm" type="button" data-ia="split">Split at hit</button><button class="btn alt sm" type="button" data-ia="like" title="Smart chop: find every hit in this sample that sounds like this pad">Find more like this</button><button class="btn alt sm" type="button" data-ia="similar" title="Find similar sounds in the library or your own folder">Find similar ↗</button><button class="btn alt sm danger" type="button" data-ia="del">Delete</button></div></div>
    <div class="itimes">
      <label>Start <input id="iS" type="number" step="0.001" min="0" value="${c.s.toFixed(3)}"></label><span class="nudge"><button class="btn alt sm" type="button" data-ia="s-" title="5 ms earlier">−</button><button class="btn alt sm" type="button" data-ia="s+" title="5 ms later">+</button></span>
      <label>End <input id="iE" type="number" step="0.001" min="0" value="${c.e.toFixed(3)}"></label><span class="nudge"><button class="btn alt sm" type="button" data-ia="e-" title="5 ms earlier">−</button><button class="btn alt sm" type="button" data-ia="e+" title="5 ms later">+</button></span>
      <span class="note" id="iLen">${(c.e - c.s).toFixed(3)} s</span>
    </div>
    <div class="row"><div class="seg light" role="group" aria-label="Play mode">${Object.entries(MODES).map(([k, [l]]) => `<button type="button" data-play="${k}" aria-pressed="${o.play === k}">${l}</button>`).join('')}</div>
      <label class="chk sm"><input type="checkbox" data-opt="rev" ${o.rev ? 'checked' : ''}> Reverse</label>
      <label class="chk sm" title="Pads in the choke group cut each other off, like open and closed hi-hats"><input type="checkbox" data-opt="choke" ${o.choke ? 'checked' : ''}> Choke group</label>
      <label class="chk sm"><input type="checkbox" data-opt="keep" ${o.keep ? 'checked' : ''}> In the kit</label></div>
    <div class="isliders">${SLIDERS.map(([k, l, lo, hi, st, f]) => `<label class="islider"><span>${l} <b data-v="${k}">${f(o[k])}</b></span>
      <input type="range" data-k="${k}" min="${st === 'log' ? 0 : lo}" max="${st === 'log' ? 1000 : hi}" step="${st === 'log' ? 1 : st}" value="${st === 'log' ? logPos(o[k], lo, hi) : o[k]}" title="Double-click to reset"></label>`).join('')}</div>
    <div class="row"><button class="btn ghost sm" type="button" data-ia="all">Copy these settings to every pad</button><button class="btn ghost sm" type="button" data-ia="reset">Reset sound</button></div>`;
}
const box = $('#insp');
box.addEventListener('click', e => {
  const b = e.target.closest('[data-ia],[data-play]'); if (!b || !chops[sel]) return;
  const c = chops[sel];
  if (b.dataset.play) { pushUndo(); c.o.play = b.dataset.play; render(); return; }
  switch (b.dataset.ia) {
    case 'play': trigger(sel); setTimeout(() => release(sel), 400); break;
    case 'fit': fitSel(); break;
    case 'dup': duplicate(sel); break;
    case 'split': splitChop(sel); break;
    case 'del': deleteChop(sel); break;
    case 's-': nudge(sel, 's', -5); break; case 's+': nudge(sel, 's', 5); break;
    case 'e-': nudge(sel, 'e', -5); break; case 'e+': nudge(sel, 'e', 5); break;
    case 'all': pushUndo(); chops.forEach(x => { x.o = { ...c.o, keep: x.o.keep }; }); render(); toast('Settings copied to every pad'); break;
    case 'like': useAsRef(sel); document.querySelector('.seg [data-mode=smart]').click(); $('#smWhat').value = 'match'; smartUI(); autoChop(); break;
    case 'similar': {
      const w = window.open('', '_blank');   // open now (inside the click) so it isn't blocked as a pop-up
      renderChop(sel, { trim: true, norm: true }).then(pcm => putHandoff(new Blob([wav(pcm, SR)], { type: 'audio/wav' }), `Pad ${sel + 1}${fileLabel ? ' of ' + fileLabel.replace(/\.[^.]+$/, '').slice(0, 30) : ''}`))
        .then(() => { if (w) w.location = 'similar.html?from=chop'; else location.href = 'similar.html?from=chop'; })
        .catch(() => { w?.close(); toast('Couldn’t send that pad'); });
      break;
    }
    case 'reset': pushUndo(); c.o = { ...defOpts(), keep: c.o.keep }; render(); break;
  }
});
let sliderUndo = false;
box.addEventListener('input', e => {
  const c = chops[sel]; if (!c) return;
  const k = e.target.dataset.k;
  if (k) {
    if (!sliderUndo) { pushUndo(); sliderUndo = true; }
    const def = SLIDERS.find(x => x[0] === k), v = def[4] === 'log' ? logVal(+e.target.value, def[2], def[3]) : +e.target.value;
    c.o[k] = v; box.querySelector(`[data-v="${k}"]`).textContent = def[5](v);
    if (k === 'gain') { for (const vo of voices) if (vo.i === sel && !vo.stopping) vo.g.gain.setTargetAtTime(Math.pow(10, v / 20), ac().currentTime, 0.02); }
    retune(sel);
  }
});
box.addEventListener('change', e => {
  sliderUndo = false;
  const c = chops[sel]; if (!c) return;
  if (e.target.dataset.k) { renderPads(); renderPadsSel(); return; }
  const opt = e.target.dataset.opt;
  if (opt) { pushUndo(); c.o[opt] = e.target.checked; render(); return; }
  if (e.target.id === 'iS' || e.target.id === 'iE') {
    pushUndo(); const v = +e.target.value;
    if (e.target.id === 'iS') moveLinked(c, 's', clamp(v, 0, c.e - 0.01)); else moveLinked(c, 'e', clamp(v, c.s + 0.01, dur()));
    render();
  }
});
box.addEventListener('dblclick', e => {
  const k = e.target.dataset?.k; if (!k || !chops[sel]) return;
  pushUndo(); chops[sel].o[k] = defOpts()[k]; render(); retune(sel);
});

function render() { renderPads(); renderInspector(); base = null; draw(); $('#cUndo').disabled = !undoSt.length; $('#cRedo').disabled = !redoSt.length; }

// ---------- global controls ----------
$('#cPlay').addEventListener('click', () => transport() ? stopAll() : playFrom(cursor));
$('#cTap').addEventListener('click', tapChop);
$('#cStop').addEventListener('click', stopAll);
$('#cUndo').addEventListener('click', undo);
$('#cRedo').addEventListener('click', redo);
$('#cClear').addEventListener('click', () => { if (!chops.length) return; pushUndo(); stopAll(); chops = []; sel = -1; render(); toast('All chops cleared. Ctrl+Z brings them back.'); });
$('#cSort').addEventListener('click', () => { if (chops.length < 2) return; pushUndo(); const cur = chops[sel]; chops.sort((a, b) => a.s - b.s); sel = chops.indexOf(cur); render(); });
$('#cVol').addEventListener('input', e => { if (master) master.gain.setTargetAtTime(+e.target.value, ac().currentTime, 0.02); });
['cSnap', 'cGrid'].forEach(id => $('#' + id).addEventListener('change', () => { $('#cGridWrap').hidden = snapMode() !== 'grid'; base = null; draw(); }));

// MIDI pads: notes 36-51 (C1-D#2) play pads 1-16, with velocity
$('#cMidi').addEventListener('click', async () => {
  if (!navigator.requestMIDIAccess) { toast('This browser can’t use MIDI controllers. Try Chrome or Edge.'); return; }
  try {
    const m = await navigator.requestMIDIAccess();
    const hook = () => { const names = []; m.inputs.forEach(inp => { names.push(inp.name); inp.onmidimessage = ev => { const [st, note, vel] = ev.data, cmd = st & 0xf0, i = note - 36; if (i < 0 || i >= MAXP) return; if (cmd === 0x90 && vel > 0) { if (chops[i]) { sel = i; trigger(i, 0.25 + vel / 127 * 0.75); flashPad(i); renderPadsSel(); } else if (transport()) tapChop(); } else if (cmd === 0x80 || (cmd === 0x90 && vel === 0)) release(i); }; }); $('#cMidi').textContent = names.length ? `MIDI: ${names[0].slice(0, 22)}` : 'MIDI: no device'; return names.length; };
    const n = hook(); m.onstatechange = hook;
    toast(n ? 'MIDI connected. Notes C1 to D#2 play pads 1 to 16.' : 'No MIDI controller found. Plug one in; it connects automatically.');
  } catch { toast('MIDI access was blocked'); }
});

// keyboard
const held = new Set();
document.addEventListener('keydown', e => {
  if (!src || $('#chopper').hidden || e.altKey && !/Arrow/.test(e.key) || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.closest('.modal,.searchmodal')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
  if (e.ctrlKey || e.metaKey) return;
  const i = KEYS.indexOf(k);
  if (i >= 0) {
    e.preventDefault(); if (e.repeat || held.has(k)) return; held.add(k);
    if (chops[i]) { sel = i; trigger(i); flashPad(i); renderInspector(); renderPadsSel(); }
    else if (transport()) tapChop();
    return;
  }
  if (k === ' ') { e.preventDefault(); transport() ? stopAll() : playFrom(cursor); return; }
  if (k === 'enter') { e.preventDefault(); tapChop(); return; }
  if (k === 'escape') { stopAll(); return; }
  if ((k === 'delete' || k === 'backspace') && chops[sel]) { e.preventDefault(); deleteChop(sel); return; }
  if (k === 'arrowright' || k === 'arrowleft') {
    e.preventDefault(); const dir = k === 'arrowright' ? 1 : -1;
    if (e.shiftKey && chops[sel]) { nudge(sel, 's', dir * 5); return; }
    if (e.altKey && chops[sel]) { nudge(sel, 'e', dir * 5); return; }
    if (chops.length) { sel = clamp((sel < 0 ? 0 : sel) + dir, 0, chops.length - 1); render(); }
    return;
  }
  if (k === '=' || k === '+') { zoom(0.6); return; }
  if (k === '-') { zoom(1.6); return; }
  if (k === '0') { viewTo(0, dur()); return; }
});
document.addEventListener('keyup', e => { const k = e.key.toLowerCase(); if (!held.has(k)) return; held.delete(k); release(KEYS.indexOf(k)); });

// ---------- render a chop with its settings (for kits and downloads) ----------
async function renderChop(i, { trim, norm }) {
  const c = chops[i], o = c.o, rate = Math.pow(2, o.pitch / 12), d = Math.max(0.01, c.e - c.s), len = Math.max(1, Math.round(Math.min(d / rate, MAXS + 2) * SR));
  const oc2 = new OfflineAudioContext(1, len, SR), s = oc2.createBufferSource();
  s.buffer = o.rev ? reversed() : src; s.playbackRate.value = rate;
  const hp = oc2.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = o.hp;
  const lp = oc2.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = o.lp;
  const g = oc2.createGain(), att = Math.max(0.001, o.att / 1000), endT = len / SR, rl = Math.min(o.rel / 1000, endT * 0.5);
  g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(1, att); g.gain.setValueAtTime(1, Math.max(att, endT - rl)); g.gain.linearRampToValueAtTime(0, endT);
  s.connect(hp).connect(lp).connect(g).connect(oc2.destination);
  s.start(0, o.rev ? src.duration - c.e : c.s, d);
  let f = (await oc2.startRendering()).getChannelData(0);
  if (trim) { const th = 0.004; let st = 0, en = f.length; while (st < en && Math.abs(f[st]) < th) st++; while (en > st && Math.abs(f[en - 1]) < th) en--; st = Math.max(0, st - Math.round(SR * 0.003)); en = Math.min(f.length, en + Math.round(SR * 0.02)); if (en - st > 32) f = f.slice(st, en); }
  if (f.length > MAXS * SR) f = f.slice(0, MAXS * SR);
  let gain = Math.pow(10, o.gain / 20); if (norm) { let p = 0; for (const v of f) p = Math.max(p, Math.abs(v)); if (p > 1e-4) gain = 0.89 / p; }
  f = f.slice(); if (gain !== 1) for (let j = 0; j < f.length; j++) f[j] *= gain;
  const fi = Math.min(f.length, Math.round(SR * 0.002)), fo = Math.min(f.length, Math.round(SR * 0.008));
  for (let j = 0; j < fi; j++) f[j] *= j / fi; for (let j = 0; j < fo; j++) f[f.length - 1 - j] *= j / fo;
  return floatToPCM(f);
}
const kitIdx = () => chops.map((c, i) => c.o.keep ? i : -1).filter(i => i >= 0);
const expOpts = () => ({ trim: $('#xTrim').checked, norm: $('#xNorm').checked });

// one click: the kit's pads (with their sound settings) straight into the beat maker, in a new tab
$('#cSend').addEventListener('click', async () => {
  if (!src) return; const idx = kitIdx().slice(0, 8); if (!idx.length) { toast('Put at least one pad in the kit'); return; }
  const w = window.open('', '_blank'), b = $('#cSend'); b.disabled = true;
  try {
    const chops = [];
    for (const [n, i] of idx.entries()) { b.textContent = `Rendering ${n + 1}/${idx.length}…`; chops.push({ name: `Pad ${i + 1}`, blob: new Blob([wav(await renderChop(i, expOpts()), SR)], { type: 'audio/wav' }) }); }
    await putHandoff({ chops }, fileLabel.replace(/\.[^.]+$/, '').slice(0, 40));
    if (w) w.location = 'beats.html?from=chopper'; else location.href = 'beats.html?from=chopper';
  } catch (e) { console.error(e); w?.close(); toast('Couldn’t send the chops'); }
  b.disabled = false; b.textContent = 'Send to beat maker ↗';
});
$('#cZip').addEventListener('click', async () => {
  if (!src) return; const idx = kitIdx(); if (!idx.length) { toast('Put at least one pad in the kit'); return; }
  const b = $('#cZip'); b.disabled = true;
  try {
    const files = [];
    for (const [n, i] of idx.entries()) { b.textContent = `Rendering ${n + 1}/${idx.length}…`; files.push({ name: `${String(i + 1).padStart(2, '0')} pad ${i + 1}.wav`, data: wav(await renderChop(i, expOpts()), SR) }); }
    const base = ($('#kName').value.trim() || fileLabel.replace(/\.[^.]+$/, '') || 'chops').replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'chops';
    download(zip(files), base + '.zip'); toast(`Downloaded ${files.length} chops`);
  } catch (e) { console.error(e); toast('Couldn’t render the chops'); }
  b.disabled = false; b.textContent = '↓ Download chops (.zip)';
});

$('#kitForm').addEventListener('submit', async e => {
  e.preventDefault(); const msg = $('#kMsg');
  if (!state.me) { needSignIn(msg); return; }
  if (!await ensureProfile()) { msg.textContent = state.banned ? 'Your account has been suspended from posting.' : 'Pick a username first.'; return; }
  if (!src) { msg.textContent = 'Load and chop a file first.'; return; }
  if (!$('#kOk').checked) { msg.textContent = 'Confirm you have the right to share these sounds.'; return; }
  const name = $('#kName').value.trim(); if (!name) { msg.textContent = 'Give the kit a name.'; return; }
  const idx = kitIdx(); if (!idx.length) { msg.textContent = 'Put at least one pad in the kit.'; return; }
  stopAll(); $('#kSave').disabled = true;
  const id = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), out2 = []; let trimmed = 0;
  try {
    for (let n = 0; n < idx.length; n++) {
      msg.textContent = `Saving chop ${n + 1} of ${idx.length}…`;
      const c = chops[idx[n]]; if ((c.e - c.s) / Math.pow(2, c.o.pitch / 12) > MAXS) trimmed++;
      const pcm = await renderChop(idx[n], expOpts()), cid = `${id}-${n}`;
      await setDoc(doc(db, 'chopaudio', cid), { b64: toB64(pcm), sr: SR, pack: id, by: state.uid });
      out2.push({ id: cid, d: +(pcm.length / SR).toFixed(2), f: soundPrint(monoOfPCM(pcm, SR)) });   // fingerprint for Find similar
    }
    await setDoc(doc(db, 'packs', id), { name, src: $('#kSrc').value.trim().slice(0, 100), bpm: $('#kBpm').value.trim().slice(0, 6), key: $('#kKey').value.trim().slice(0, 12), rights: $('#kRights').value, tags: $('#kTags').value.split(',').map(t => t.trim().toLowerCase()).filter(Boolean).slice(0, 8), chops: out2, by: state.uid, byName: (state.me.displayName || '').slice(0, 60), at: serverTimestamp() });
    msg.innerHTML = `Saved ${out2.length} chops${trimmed ? ` (${trimmed} trimmed to ${MAXS} s)` : ''}. <a href="beats.html?kit=${encodeURIComponent(id)}">Make a beat with it →</a>`; toast('Kit saved to the library');
  } catch (err) { console.error(err); msg.textContent = err?.code === 'resource-exhausted' ? 'The database quota is used up for today. Try again tomorrow.' : 'Couldn’t save the kit (' + (err?.code || 'error') + ').'; }
  $('#kSave').disabled = false;
});
updateTransport(false);
