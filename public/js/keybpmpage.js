// Key & BPM finder page: one file -> full breakdown with listening checks; several files -> a batch table.
import { $, esc, toast, download } from './core.js?v=20261201m';
import { ac } from './audio.js?v=20261201m';
import { analyze, compatible, NOTES } from './keybpm.js?v=20261201m';

const AUDIO_RE = /\.(wav|mp3|aif|aiff|flac|m4a|ogg|opus|aac)$/i;
let one = null, chosenBpm = 0, rows = [], sortBy = 'name';
const pct = v => Math.round(v * 100) + '%';
const confWord = v => v >= 0.75 ? 'High' : v >= 0.45 ? 'Medium' : 'Low';
const fmtDur = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- input ----------
const drop = $('#kDrop'), fileIn = $('#kFile'), dirIn = $('#kDir');
drop.addEventListener('click', () => fileIn.click());
drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } });
$('#kFolder').addEventListener('click', () => dirIn.click());
[fileIn, dirIn].forEach(i => i.addEventListener('change', () => { const fs = [...i.files]; i.value = ''; handle(fs); }));
['dragover', 'dragenter'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('on'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('on')));
drop.addEventListener('drop', e => { e.preventDefault(); handle([...e.dataTransfer.files]); });

async function handle(files) {
  const list = files.filter(f => AUDIO_RE.test(f.name) || f.type.startsWith('audio/')).slice(0, 300);
  if (!list.length) { toast('No audio files there'); return; }
  stopCheck();
  if (list.length === 1) return analyzeOne(list[0]);
  $('#kOne').hidden = true; $('#kBatch').hidden = false; rows = [];
  for (let i = 0; i < list.length; i++) {
    $('#kStatus').textContent = `Analysing ${i + 1} of ${list.length}…`;
    try { const buf = await ac().decodeAudioData(await list[i].arrayBuffer()); const r = analyze(buf); rows.push({ name: list[i].webkitRelativePath || list[i].name, file: list[i], ...r }); }
    catch { rows.push({ name: list[i].name, file: list[i], error: true }); }
    if (i % 3 === 2) { renderBatch(); await new Promise(r => setTimeout(r)); }
  }
  $('#kStatus').textContent = `${rows.filter(r => !r.error).length} files analysed${rows.some(r => r.error) ? ` · ${rows.filter(r => r.error).length} couldn’t be read` : ''}`;
  renderBatch();
}

// ---------- one file ----------
async function analyzeOne(file) {
  $('#kBatch').hidden = true; $('#kOne').hidden = false; $('#kOne').innerHTML = '<div class="empty">Listening…</div>'; $('#kStatus').textContent = '';
  await new Promise(r => setTimeout(r, 30));
  try { const buf = await ac().decodeAudioData(await file.arrayBuffer()); one = { name: file.name, buf, ...analyze(buf) }; }
  catch (e) { console.error(e); $('#kOne').innerHTML = '<div class="empty">Couldn’t read that file. Try WAV or MP3.</div>'; return; }
  chosenBpm = one.tempo ? one.tempo.bpm : 0; renderOne();
}
function chromaBars(ch, tonic) {
  const mx = Math.max(...ch) || 1;
  return `<div class="kbchroma" aria-label="How much each note sounds">${ch.map((v, i) => `<div class="kbc ${i === tonic ? 'on' : ''}"><i style="height:${Math.max(4, v / mx * 100)}%"></i><span>${NOTES[i]}</span></div>`).join('')}</div>`;
}
function renderOne() {
  const t = one.tempo, k = one.key;
  $('#kOne').innerHTML = `<div class="kbres">
    <div class="kbhead"><div><b>${esc(one.name.slice(0, 70))}</b><div class="note">${fmtDur(one.duration)}${one.duration > 150 ? ' · first 2½ minutes analysed' : ''}</div></div>
      <div class="row"><button class="btn sm" id="ckPlay" type="button">▶ Play with click</button><button class="btn alt sm" id="ckDrone" type="button">Key drone</button><button class="btn ghost sm" id="ckStop" type="button">■ Stop</button></div></div>
    <div class="kbcards">
      <div class="card kbcard"><span class="track">TEMPO</span>
        ${t ? `<div class="kbbig"><b id="bpmBig">${chosenBpm}</b> <span>BPM</span></div>
        <div class="kbconf"><span>Confidence: ${confWord(t.confidence)}</span><i style="--w:${pct(t.confidence)}"></i></div>
        ${t.alternatives.length ? `<div class="row kbalts"><span class="note">Could also be heard as</span>${[{ bpm: t.bpm }, ...t.alternatives].map(a => `<button class="btn sm ${a.bpm === chosenBpm ? '' : 'alt'}" type="button" data-bpm="${a.bpm}">${a.bpm}</button>`).join('')}</div>` : ''}
        <div class="row" style="margin-top:8px"><span class="note">Nudge</span><button class="btn ghost sm" type="button" data-nudge="-1">−1</button><button class="btn ghost sm" type="button" data-nudge="-0.1">−0.1</button><button class="btn ghost sm" type="button" data-nudge="0.1">+0.1</button><button class="btn ghost sm" type="button" data-nudge="1">+1</button></div>`
        : '<p class="note">Too short to find a tempo. Try at least 3 seconds.</p>'}
      </div>
      <div class="card kbcard"><span class="track">KEY</span>
        <div class="kbbig"><b>${esc(k.long)}</b> <span class="kbcam">${esc(k.camelot)}</span></div>
        <div class="kbconf"><span>Confidence: ${confWord(k.confidence)}${k.confidence < 0.3 ? ' (mostly drums or noise?)' : ''}</span><i style="--w:${pct(k.confidence)}"></i></div>
        <p class="note" style="margin:6px 0">Relative ${k.mode === 'major' ? 'minor' : 'major'}: <b>${esc(k.relative)}</b> (same notes). Next closest: ${k.others.map(o => esc(o.key)).join(', ')}.</p>
        <div class="row kbmix"><span class="note">Mixes with</span>${compatible(k.camelot).map(c => `<span class="bchip">${esc(c.key)} · ${c.camelot}</span>`).join('')}</div>
      </div>
    </div>
    ${chromaBars(k.chroma, k.tonic)}
  </div>`;
}
$('#kOne').addEventListener('click', e => {
  const b = e.target.closest('[data-bpm],[data-nudge],#ckPlay,#ckDrone,#ckStop'); if (!b || !one) return;
  if (b.dataset.bpm) { chosenBpm = +b.dataset.bpm; renderOne(); if (check.click) startCheck(); }
  else if (b.dataset.nudge) { chosenBpm = Math.round((chosenBpm + +b.dataset.nudge) * 10) / 10; renderOne(); if (check.click) startCheck(); }
  else if (b.id === 'ckPlay') startCheck();
  else if (b.id === 'ckDrone') drone();
  else stopCheck();
});

// ---------- listening checks ----------
const check = { nodes: [], click: false };
function stopCheck() { for (const n of check.nodes) { try { n.stop(); } catch {} } check.nodes = []; check.click = false; }
function startCheck() {
  stopCheck(); const c = ac(); c.resume && c.resume(); const t0 = c.currentTime + 0.05, dur = Math.min(one.buf.duration, 60);
  const s = c.createBufferSource(); s.buffer = one.buf; s.connect(c.destination); s.start(t0, 0, dur); check.nodes.push(s); check.click = true;
  if (!chosenBpm) return;
  // a click on every beat, starting on the first strong hit
  const step = 60 / chosenBpm, first = firstHit(one.buf);
  for (let i = 0, t = first; t < dur; t += step, i++) {
    const o = c.createOscillator(), g = c.createGain(); o.frequency.value = i % 4 === 0 ? 1760 : 1320;
    g.gain.setValueAtTime(0.0001, t0 + t); g.gain.exponentialRampToValueAtTime(0.35, t0 + t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t0 + t + 0.05);
    o.connect(g).connect(c.destination); o.start(t0 + t); o.stop(t0 + t + 0.06); check.nodes.push(o);
  }
}
function firstHit(buf) { const d = buf.getChannelData(0), sr = buf.sampleRate; let pk = 0; for (let i = 0; i < Math.min(d.length, sr * 10); i += 8) pk = Math.max(pk, Math.abs(d[i])); for (let i = 0; i < Math.min(d.length, sr * 10); i += 4) if (Math.abs(d[i]) > pk * 0.5) return i / sr; return 0; }
function drone() {
  stopCheck(); const c = ac(), k = one.key, t = c.currentTime + 0.02, root = 220 * Math.pow(2, ((k.tonic - 9 + 12) % 12) / 12);
  const s = c.createBufferSource(); s.buffer = one.buf; const gs = c.createGain(); gs.gain.value = 0.8; s.connect(gs).connect(c.destination); s.start(t, 0, Math.min(one.buf.duration, 30)); check.nodes.push(s);
  for (const r of [1, k.mode === 'minor' ? Math.pow(2, 3 / 12) : Math.pow(2, 4 / 12), 1.5, 0.5]) {
    const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = root * r;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.4); g.gain.setValueAtTime(0.07, t + 29); g.gain.exponentialRampToValueAtTime(0.0001, t + 30);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + 30.1); check.nodes.push(o);
  }
  toast(`Playing ${/^[AEF]/.test(k.long) ? 'an' : 'a'} ${k.long} chord under your track. It should sound settled, not clashing.`);
}

// ---------- batch ----------
function renderBatch() {
  const ok = rows.filter(r => !r.error), key = { name: r => r.name.toLowerCase(), bpm: r => r.tempo ? r.tempo.bpm : 0, key: r => r.key.camelot.padStart(3, '0'), dur: r => r.duration }[sortBy];
  const list = [...ok].sort((a, b) => { const x = key(a), y = key(b); return x < y ? -1 : x > y ? 1 : 0; });
  $('#kBatch').innerHTML = `<div class="secthead"><h2 class="h2s">${ok.length} files</h2><span class="row"><button class="btn alt sm" id="csvCopy" type="button">Copy as CSV</button><button class="btn sm" id="csvDl" type="button">↓ CSV</button></span></div>
    <div class="kbtable"><table><thead><tr>${[['name', 'File'], ['dur', 'Length'], ['bpm', 'BPM'], ['key', 'Key']].map(([k, l]) => `<th><button type="button" data-sort="${k}" aria-pressed="${sortBy === k}">${l}${sortBy === k ? ' ▾' : ''}</button></th>`).join('')}<th>Camelot</th></tr></thead>
    <tbody>${list.map(r => `<tr><td title="${esc(r.name)}">${esc(r.name.split('/').pop())}</td><td>${fmtDur(r.duration)}</td><td>${r.tempo ? `<b>${r.tempo.bpm}</b>${r.tempo.alternatives[0] ? ` <span class="note">or ${r.tempo.alternatives[0].bpm}</span>` : ''}` : '—'}</td><td><b>${esc(r.key.key)}</b>${r.key.confidence < 0.3 ? ' <span class="note">?</span>' : ''}</td><td>${esc(r.key.camelot)}</td></tr>`).join('')}</tbody></table></div>`;
}
const csv = () => 'file,length_s,bpm,bpm_alt,key,camelot,key_confidence\n' + rows.filter(r => !r.error).map(r => [`"${r.name.replace(/"/g, '""')}"`, r.duration.toFixed(2), r.tempo ? r.tempo.bpm : '', r.tempo?.alternatives[0]?.bpm || '', r.key.key, r.key.camelot, r.key.confidence.toFixed(2)].join(',')).join('\n');
$('#kBatch').addEventListener('click', async e => {
  const s = e.target.closest('[data-sort]'); if (s) { sortBy = s.dataset.sort; renderBatch(); return; }
  if (e.target.closest('#csvDl')) download(new Blob([csv()], { type: 'text/csv' }), 'key-bpm.csv');
  if (e.target.closest('#csvCopy')) { try { await navigator.clipboard.writeText(csv()); toast('Copied'); } catch { toast('Couldn’t copy'); } }
});

// ---------- tap tempo ----------
let taps = [];
function tap() {
  const now = performance.now(); if (taps.length && now - taps[taps.length - 1] > 2500) taps = [];
  taps.push(now); if (taps.length > 16) taps.shift();
  const b = $('#tapBtn'); b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit');
  if (taps.length < 2) { $('#tapBpm').textContent = '…'; $('#tapInfo').textContent = '1 tap'; return; }
  const iv = taps.slice(1).map((t, i) => t - taps[i]), avg = iv.reduce((a, v) => a + v, 0) / iv.length;
  $('#tapBpm').textContent = (60000 / avg).toFixed(1); $('#tapInfo').textContent = `${taps.length} taps`;
}
$('#tapBtn').addEventListener('pointerdown', e => { e.preventDefault(); tap(); });
$('#tapReset').addEventListener('click', () => { taps = []; $('#tapBpm').textContent = 'TAP'; $('#tapInfo').textContent = '0 taps'; });
document.addEventListener('keydown', e => { if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)) { e.preventDefault(); tap(); } });
