// Find similar sounds: fingerprint an uploaded sample (or one of its hits) and rank the shared library's chops,
// or the user's own folder of sounds, by how close they sound.
import { $, esc, toast, download } from './core.js?v=20261201m';
import { db, fbOk, collection, query, orderBy, limit, getDocs } from './fb.js?v=20261201m';
import { ac, getChop, wav, playBuf } from './audio.js?v=20261201m';
import { putHandoff, takeHandoff } from './handoff.js?v=20261201m';
import { handleOf } from './profiles.js?v=20261201m';
import { starterKits, starterChop, pcmOf } from './starterkits.js?v=20261201m';
import { FV, fingerprint, monoOf, monoOfPCM, describe, compare, PRESETS, hitsOf, slice, SR_F } from './simfeat.js?v=20261201m';

const SCAN_CAP = 240;   // older library chops (no stored fingerprint) analysed per search; the rest next time
const AUDIO_RE = /\.(wav|mp3|aif|aiff|flac|m4a|ogg|opus|aac)$/i;
let Q = null, part = -1, srcMode = 'lib', mode = 'overall', libItems = null, mineItems = [], lastRes = [], voice = null;

// ---------- fingerprint cache (IndexedDB, shared with the handoff store) ----------
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('chopshop', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
let cache = {}, cacheDirty = false;
async function loadCache() { try { const d = await idb(); cache = await new Promise(res => { const g = d.transaction('kv').objectStore('kv').get('simfeat'); g.onsuccess = () => res(g.result || {}); g.onerror = () => res({}); }); } catch { cache = {}; } }
async function saveCache() { if (!cacheDirty) return; cacheDirty = false; try { const d = await idb(); d.transaction('kv', 'readwrite').objectStore('kv').put(cache, 'simfeat'); } catch {} }
const cacheReady = loadCache();

// ---------- playback ----------
function play(buf, a = 0, b = null) { try { voice?.stop(); } catch {} voice = playBuf(buf, a, b); }
const decoded = new Map();
async function decodeFile(file) {
  if (decoded.has(file)) return decoded.get(file);
  const buf = await ac().decodeAudioData(await file.arrayBuffer());
  decoded.set(file, buf); if (decoded.size > 24) decoded.delete(decoded.keys().next().value);
  return buf;
}

// ---------- your sample ----------
const qDrop = $('#qDrop'), qFile = $('#qFile'), qCard = qDrop.parentElement;
qDrop.addEventListener('click', () => qFile.click());
qDrop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); qFile.click(); } });
$('#qNew').addEventListener('click', () => qFile.click());
qFile.addEventListener('change', () => { if (qFile.files[0]) loadQuery(qFile.files[0], qFile.files[0].name); qFile.value = ''; });
['dragover', 'dragenter'].forEach(t => qCard.addEventListener(t, e => { e.preventDefault(); qDrop.classList.add('on'); }));
['dragleave', 'drop'].forEach(t => qCard.addEventListener(t, () => qDrop.classList.remove('on')));
qCard.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) loadQuery(f, f.name); });

const metaLine = f => { const d = describe(f); return d ? [d.kind, d.dur.toFixed(2) + ' s', d.bright + (d.noisy ? ', noisy' : ''), d.key && (d.key.startsWith('≈') ? 'note ' + d.key.slice(2) : 'key ' + d.key)].filter(Boolean).join(' · ') : ''; };
async function loadQuery(blob, name) {
  $('#qName').textContent = 'Listening…'; $('#qMeta').textContent = ''; $('#qBox').hidden = false; qDrop.hidden = true;
  try {
    const buf = await ac().decodeAudioData(await blob.arrayBuffer()), x = monoOf(buf);
    Q = { name, buf, x, f: fingerprint(x), hits: x.length > SR_F * 1.2 ? hitsOf(x) : [] };
  } catch (e) { console.error(e); Q = null; $('#qName').textContent = 'Couldn’t read that file. Try WAV or MP3.'; qDrop.hidden = false; updateGo(); return; }
  part = -1;
  $('#qName').textContent = name.slice(0, 60);
  $('#qMeta').textContent = metaLine(Q.f) + (Q.buf.duration > 30 ? ' · first 30 s used' : '');
  renderParts(); drawQuery(); updateGo();
  if (srcMode === 'lib') search();
  else if (srcMode === 'mine' && mineItems.length) search();
}
function renderParts() {
  const box = $('#qParts');
  if (!Q || Q.hits.length < 2) { box.innerHTML = ''; box.hidden = true; $('#qPartsNote').textContent = ''; return; }
  box.hidden = false;
  box.innerHTML = `<button type="button" data-part="-1" aria-pressed="${part === -1}">Whole sample</button>` + Q.hits.map((h, i) => `<button type="button" data-part="${i}" aria-pressed="${part === i}">Hit ${i + 1}</button>`).join('');
  $('#qPartsNote').textContent = part === -1 ? 'Or match a single hit inside your sample, like just the kick or one chord.' : `Matching hit ${part + 1} (${(Q.hits[part].b - Q.hits[part].a).toFixed(2)} s) · ${metaLine(partF())}`;
}
const partF = () => { if (part < 0) return Q.f; const h = Q.hits[part]; return h.f || (h.f = fingerprint(slice(Q.x, h.a, h.b))); };
$('#qParts').addEventListener('click', e => {
  const b = e.target.closest('[data-part]'); if (!b || !Q) return;
  part = +b.dataset.part; renderParts(); drawQuery();
  if (part >= 0) play(Q.buf, Q.hits[part].a, Q.hits[part].b);
  if (lastRes.length || (srcMode === 'mine' && mineItems.length)) search();
});
$('#qPlay').addEventListener('click', () => { if (!Q) return; part >= 0 ? play(Q.buf, Q.hits[part].a, Q.hits[part].b) : play(Q.buf, 0, Math.min(Q.buf.duration, 30)); });
function drawQuery() {
  const c = $('#qWave'), W = c.clientWidth, H = c.clientHeight, dpr = devicePixelRatio || 1; if (!W || !Q) return;
  c.width = W * dpr; c.height = H * dpr; const g = c.getContext('2d'); g.scale(dpr, dpr);
  g.fillStyle = '#1a0f07'; g.fillRect(0, 0, W, H);
  const x = Q.x, T = x.length / SR_F, spp = x.length / W;
  Q.hits.forEach((h, i) => { g.fillStyle = i === part ? 'rgba(232,166,40,.45)' : 'rgba(255,247,232,.06)'; g.fillRect(h.a / T * W, 0, (h.b - h.a) / T * W, H); g.fillStyle = '#e8a628'; g.fillRect(h.a / T * W, 0, 1.5, H); });
  g.fillStyle = '#f1e6cf';
  for (let i = 0; i < W; i++) { let p = 0; const s = Math.floor(i * spp), e = Math.floor(s + spp); for (let j = s; j < e; j += 4) p = Math.max(p, Math.abs(x[j])); g.fillRect(i, H / 2 - p * H * 0.46, 1, Math.max(1, p * H * 0.92)); }
}
new ResizeObserver(drawQuery).observe($('#qWave'));

// ---------- where to look ----------
document.querySelectorAll('[data-src]').forEach(b => b.addEventListener('click', () => {
  srcMode = b.dataset.src;
  document.querySelectorAll('[data-src]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  $('#libBox').hidden = srcMode !== 'lib'; $('#mineBox').hidden = srcMode !== 'mine';
  updateGo(); lastRes = []; renderResults();
  if (Q && (srcMode === 'lib' || mineItems.length)) search();
}));
if (!fbOk) $('#libNote').textContent = 'Shared kits aren’t connected on this copy of the site, so this searches the Chop Shop starter kits.';
$('#mineFolder').addEventListener('click', () => $('#mineDir').click());
$('#mineFiles').addEventListener('click', () => $('#mineList').click());
['mineDir', 'mineList'].forEach(id => $('#' + id).addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; loadMine(fs); }));
async function loadMine(files) {
  const list = files.filter(f => AUDIO_RE.test(f.name) || f.type.startsWith('audio/')).slice(0, 400);
  if (!list.length) { toast('No audio files found there'); return; }
  mineItems = []; setBusy(true);
  let bad = 0;
  for (let i = 0; i < list.length; i++) {
    progress(i / list.length, `Analysing your sounds ${i + 1} of ${list.length}…`);
    try { const buf = await ac().decodeAudioData(await list[i].arrayBuffer()); mineItems.push({ type: 'mine', file: list[i], name: list[i].webkitRelativePath || list[i].name, f: fingerprint(monoOf(buf)), d: buf.duration }); }
    catch { bad++; }
    if (i % 8 === 7) await new Promise(r => setTimeout(r));   // keep the page responsive
  }
  setBusy(false);
  $('#mineNote').textContent = `${mineItems.length} sounds loaded${bad ? ` · ${bad} couldn’t be read` : ''}${files.length > 400 ? ' · first 400 used' : ''}`;
  updateGo(); if (Q) search();
}

// ---------- library ----------
async function loadLib() {
  await cacheReady;
  if (!libItems) {
    libItems = [];
    // Chop Shop starter kits: fingerprints ship in kits.json (computed on the fly if missing)
    try { (await starterKits()).forEach(k => k.chops.forEach((c, i) => libItems.push({ type: 'starter', id: `${k.id}/${i}`, kitId: k.id, idx: i, kit: k.name, pad: i + 1, name: c.name, d: c.d, f: Array.isArray(c.f) && c.f[0] === FV ? c.f : null }))); } catch (e) { console.warn('Starter kits unavailable', e); }
    const snap = fbOk ? await getDocs(query(collection(db, 'packs'), orderBy('at', 'desc'), limit(300))) : { docs: [] };
    snap.docs.forEach(d => { const p = d.data(); (Array.isArray(p.chops) ? p.chops.slice(0, 16) : []).forEach((c, i) => libItems.push({ type: 'lib', id: c.id, kitId: d.id, kit: p.name || 'Untitled kit', pad: i + 1, by: p.by, byName: p.byName, rights: p.rights, d: c.d, f: Array.isArray(c.f) && c.f[0] === FV ? c.f : null })); });
  }
  for (const it of libItems) if (!it.f && cache[it.id]) it.f = cache[it.id];
  const missing = libItems.filter(it => it.f === null).slice(0, SCAN_CAP);
  if (missing.length) {
    let done = 0;
    const work = async () => { for (let it; (it = missing.shift());) {
      try { if (it.type === 'starter') { it.f = fingerprint(monoOf(await starterChop(it.kitId, it.idx))); } else { const c = await getChop(it.id); it.f = fingerprint(monoOfPCM(c.pcm, c.sr)); } cache[it.id] = it.f; cacheDirty = true; }
      catch { it.f = false; }
      done++; progress(done / (done + missing.length), `Listening to library sounds ${done} of ${done + missing.length}…`);
    } };
    await Promise.all([work(), work(), work(), work()]);
    saveCache();
  }
  const left = libItems.filter(it => it.f === null).length;
  $('#libNote').textContent = `${libItems.filter(it => it.f).length} chops from ${new Set(libItems.map(i => i.kitId)).size} kits, including the royalty-free starter kits` + (left ? ` · ${left} more to listen to, press Find similar again to include them` : '');
}

// ---------- ranking ----------
document.querySelectorAll('#mode [data-m]').forEach(b => b.addEventListener('click', () => { mode = b.dataset.m; document.querySelectorAll('#mode [data-m]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); rerank(); }));
$('#anyKey').addEventListener('change', rerank);
$('#fKind').addEventListener('change', rerank);
$('#go').addEventListener('click', search);
function updateGo() { $('#go').disabled = !Q || (srcMode === 'lib' ? false : !mineItems.length); $('#goNote').textContent = !Q ? 'Load a sample first.' : srcMode === 'mine' && !mineItems.length ? 'Choose a folder or files to search.' : ''; }
let busy = false;
function setBusy(on) { busy = on; $('#prog').hidden = !on; $('#go').disabled = on || !Q; if (!on) $('#goNote').textContent = ''; }
function progress(p, msg) { $('#prog i').style.width = (p * 100).toFixed(1) + '%'; $('#goNote').textContent = msg; }
async function search() {
  if (!Q || busy) return;
  if (srcMode === 'lib') {
    setBusy(true); progress(0, 'Loading the library…');
    try { await loadLib(); } catch (e) { console.error(e); setBusy(false); $('#goNote').textContent = 'Couldn’t load the library right now.'; return; }
    setBusy(false);
  }
  rerank();
}
const POOL = () => (srcMode === 'lib' ? libItems || [] : mineItems).filter(it => it.f);
function rerank() {
  if (!Q) return;
  const qf = partF(), w = PRESETS[mode], anyKey = $('#anyKey').checked, kind = $('#fKind').value;
  lastRes = POOL().map(it => ({ it, d: describe(it.f), ...compare(qf, it.f, w, anyKey) }))
    .filter(r => r.d && r.score >= 0.2 && (!kind || r.d.kind === kind))
    .sort((a, b) => b.score - a.score).slice(0, 30);
  renderResults();
}
const WHY = { tone: ['Same tone', 'Similar tone'], texture: ['Same texture', 'Similar texture'], harmony: ['Same notes', 'Similar notes'], envelope: ['Same punch & length', 'Similar punch'], groove: ['Same groove', 'Similar groove'] };
const DIFF = { tone: 'different tone', texture: 'different texture', harmony: 'different notes', envelope: 'different length', groove: 'different groove' };
function why(r) {
  const qd = describe(partF()), single = qd && qd.hits < 3 && r.d.hits < 3, pitched = qd && Math.min(qd.tonal, r.d.tonal) >= 0.3;
  const keys = Object.keys(r.parts).filter(k => r.used[k] > 0.05 && !(k === 'groove' && single) && !(k === 'harmony' && !pitched)).sort((a, b) => r.parts[b] - r.parts[a]);
  const good = keys.filter(k => r.parts[k] >= 0.7).slice(0, 2).map(k => WHY[k][r.parts[k] >= 0.88 ? 0 : 1] + (k === 'harmony' && $('#anyKey').checked ? ' (any key)' : ''));
  const bad = keys.filter(k => r.parts[k] < 0.4 && r.used[k] >= 0.1).slice(-1).map(k => DIFF[k]);
  return [good.join(' · '), bad.length ? `<span class="simdiff">but ${bad[0]}</span>` : ''].filter(Boolean).join(' ');
}
function renderResults() {
  const box = $('#results');
  if (!Q) { box.innerHTML = '<div class="empty">Load a sample, pick where to look, then press <b>Find similar</b>.</div>'; $('#resNote').textContent = ''; return; }
  if (!lastRes.length) { box.innerHTML = `<div class="empty">${POOL().length ? 'Nothing matches those filters.' : srcMode === 'lib' ? 'Press <b>Find similar</b> to search the library.' : 'Choose a folder or some files to search.'}</div>`; $('#resNote').textContent = ''; return; }
  $('#resHead').textContent = part >= 0 ? `Sounds like hit ${part + 1}` : `Sounds like ${Q.name.replace(/\.[^.]+$/, '').slice(0, 40)}`;
  $('#resNote').textContent = `Top ${lastRes.length} of ${POOL().length} · ${{ overall: 'overall sound', tone: 'tone & character', harmony: 'notes & key', groove: 'groove' }[mode]}`;
  box.innerHTML = lastRes.map((r, i) => {
    const it = r.it, d = r.d, pct = Math.round(r.score * 100);
    const title = it.type === 'lib' ? `${esc(it.kit)} <span class="note">· pad ${it.pad}</span>` : it.type === 'starter' ? `${esc(it.name)} <span class="note">· ${esc(it.kit)}</span>` : esc(it.name.split('/').pop());
    const sub = it.type === 'starter' ? 'Chop Shop starter kit · <span class="pill ok">Royalty-free</span>' : it.type === 'lib' ? `by ${esc(handleOf(it.by, it.byName || 'someone'))}` : esc(it.name.includes('/') ? it.name.slice(0, it.name.lastIndexOf('/')) : 'your files');
    const acts = it.type === 'starter'
      ? `<a class="btn alt sm" href="library.html#starter">Open kit</a><a class="btn alt sm" href="beats.html?kit=${encodeURIComponent(it.kitId)}">Make a beat</a><button class="btn ghost sm" type="button" data-dl="${i}">↓ WAV</button>`
      : it.type === 'lib'
      ? `<a class="btn alt sm" href="library.html?q=${encodeURIComponent(it.kit)}#browse">Open kit</a><a class="btn alt sm" href="beats.html?kit=${encodeURIComponent(it.kitId)}">Make a beat</a><button class="btn ghost sm" type="button" data-dl="${i}">↓ WAV</button>`
      : `<button class="btn alt sm" type="button" data-chop="${i}">Chop it</button>`;
    return `<article class="simcard" style="--m:${pct}%">
      <button class="simplay" type="button" data-play="${i}" aria-label="Play">▶</button>
      <div class="simmain"><div class="simtitle"><b>${title}</b><span class="note">${sub}</span></div>
        <div class="simchips"><span>${d.kind}</span><span>${d.dur.toFixed(2)} s</span><span>${d.bright}</span>${d.key ? `<span>${d.key}</span>` : ''}</div>
        <div class="simwhy">${why(r)}</div></div>
      <div class="simscore"><b>${pct}%</b><i></i></div>
      <div class="simact">${acts}<button class="btn ghost sm" type="button" data-more="${i}" title="Search again using this sound">More like this</button></div>
    </article>`;
  }).join('');
}
async function bufOf(it) { return it.type === 'starter' ? starterChop(it.kitId, it.idx) : it.type === 'lib' ? (await getChop(it.id)).buf : decodeFile(it.file); }
const wavOf = async it => { if (it.type === 'starter') { const b = await starterChop(it.kitId, it.idx); return new Blob([wav(pcmOf(b), b.sampleRate)], { type: 'audio/wav' }); } const c = await getChop(it.id); return new Blob([wav(c.pcm, c.sr)], { type: 'audio/wav' }); };
$('#results').addEventListener('click', async e => {
  const b = e.target.closest('[data-play],[data-dl],[data-chop],[data-more]'); if (!b) return;
  const r = lastRes[+(b.dataset.play ?? b.dataset.dl ?? b.dataset.chop ?? b.dataset.more)]; if (!r) return;
  const it = r.it;
  try {
    if (b.dataset.play) { const buf = await bufOf(it); play(buf, 0, Math.min(buf.duration, 12)); b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }
    if (b.dataset.dl) download(await wavOf(it), `${(it.type === 'starter' ? `${it.kit} ${it.name}` : `${it.kit} pad ${it.pad}`).replace(/[^\w\- ]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'chop'}.wav`);
    if (b.dataset.chop) { await putHandoff(it.file, it.name.split('/').pop()); location.href = 'library.html?from=crate'; }
    if (b.dataset.more) {
      const blob = it.type === 'mine' ? it.file : await wavOf(it);
      await loadQuery(blob, it.type === 'starter' ? `${it.name} (${it.kit})` : it.type === 'lib' ? `${it.kit} pad ${it.pad}` : it.name.split('/').pop());
      scrollTo({ top: 0, behavior: 'smooth' });
    }
  } catch (err) { console.error(err); toast('That sound couldn’t load'); }
});

// a pad sent from the chopper ("Find similar")
if (new URLSearchParams(location.search).get('from') === 'chop') (async () => { try { const h = await takeHandoff(); if (h) loadQuery(h.blob, h.name); } catch (e) { console.error(e); } })();
updateGo();
