// Sample ID: post a clip or a link + timestamp, others suggest the source, the asker marks the right answer.
// idrequests/<id> = {title, desc, link, time, parts, dur, solved, solvedBy, by, byName, at}
// idaudio/<id>-<n> = 20 s mono clip at 22.05 kHz in base64 chunks; idanswers/<id> = {req, artist, title, year, link, note, by, byName, at}
import { $, esc, safeUrl, toast, ms, confirmDialog } from './core.js?v=20261201d';
import { db, fbOk, state, onUser, sub, needSignIn, canDelete, collection, doc, getDoc, setDoc, addDoc, deleteDoc, updateDoc, query, orderBy, limit, serverTimestamp } from './fb.js?v=20261201d';
import { byline, onProfiles, ensureProfile } from './profiles.js?v=20261201d';
import { ac, floatToPCM, toB64, fromB64 } from './audio.js?v=20261201d';
import { reportBtn } from './report.js?v=20261201d';
import { notify } from './notify.js?v=20261201d';
import { myName } from './social.js?v=20261201d';

const SR = 22050, MAX = 20, PART = 200000;
let reqs = [], answers = [], view = 'open', srcBuf = null, playing = null;
const openForms = new Set(), drafts = new Map();

// ---------- posting ----------
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
$('#iClip').addEventListener('change', async e => {
  const f = e.target.files[0]; srcBuf = null; $('#iClipBox').hidden = true;
  if (!f) return;
  try {
    srcBuf = await ac().decodeAudioData(await f.arrayBuffer());
    const r = $('#iStart'); r.max = Math.max(0, srcBuf.duration - 1).toFixed(1); r.value = 0; $('#iStartV').textContent = '0:00';
    $('#iClipInfo').textContent = `${fmt(srcBuf.duration)} long. We keep ${MAX} seconds from where you start it.`;
    $('#iClipBox').hidden = false;
  } catch { toast('Couldn’t read that audio file'); e.target.value = ''; }
});
$('#iStart').addEventListener('input', e => { $('#iStartV').textContent = fmt(+e.target.value); });
async function renderClip() {
  const st = +$('#iStart').value, dur = Math.min(MAX, srcBuf.duration - st), len = Math.max(1, Math.round(dur * SR));
  const oc = new OfflineAudioContext(1, len, SR), s = oc.createBufferSource();
  s.buffer = srcBuf; s.connect(oc.destination); s.start(0, st, dur);
  const f = (await oc.startRendering()).getChannelData(0).slice();
  let p = 0; for (const v of f) p = Math.max(p, Math.abs(v));
  if (p > 1e-4) { const g = 0.9 / p; for (let i = 0; i < f.length; i++) f[i] *= g; }
  const fade = Math.min(f.length, Math.round(SR * 0.5)); for (let i = 0; i < fade; i++) f[f.length - 1 - i] *= i / fade;
  return floatToPCM(f);
}
$('#iPlay').addEventListener('click', async () => {
  if (!srcBuf) return;
  const pcm = await renderClip(), b = ac().createBuffer(1, pcm.length, SR), d = b.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) d[i] = pcm[i] / 32768;
  play(b);
});
function play(buf) {
  const c = ac(); c.resume && c.resume();
  if (playing) { try { playing.stop(); } catch {} }
  const s = c.createBufferSource(); s.buffer = buf; s.connect(c.destination); s.start(); playing = s;
}

$('#idForm').addEventListener('submit', async e => {
  e.preventDefault();
  const m = $('#iMsg');
  if (!state.me) { needSignIn(m); return; }
  if (!await ensureProfile()) { m.textContent = state.banned ? 'Your account has been suspended from posting.' : 'Pick a username first.'; return; }
  const title = $('#iTitle').value.trim().slice(0, 100), link = $('#iLink').value.trim();
  if (!title) { m.textContent = 'Say what you’re trying to identify.'; return; }
  if (link && !safeUrl(link)) { m.textContent = 'Links need to start with https://'; return; }
  if (!link && !srcBuf) { m.textContent = 'Add a link or upload a clip so people can hear it.'; return; }
  const b = $('#iSubmit'); b.disabled = true;
  const id = 'R' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  try {
    let parts = 0, dur = 0;
    if (srcBuf) {
      m.textContent = 'Encoding the clip…';
      const pcm = await renderClip(); parts = Math.ceil(pcm.length / PART); dur = Math.round(pcm.length / SR * 10) / 10;
      for (let i = 0; i < parts; i++) { m.textContent = `Uploading clip ${i + 1} of ${parts}…`; await setDoc(doc(db, 'idaudio', `${id}-${i}`), { b64: toB64(pcm.slice(i * PART, (i + 1) * PART)), sr: SR, part: i, req: id, by: state.uid }); }
    }
    await setDoc(doc(db, 'idrequests', id), { title, desc: $('#iDesc').value.trim().slice(0, 500), link: link.slice(0, 300), time: $('#iTime').value.trim().slice(0, 20), parts, dur, solved: '', solvedBy: '', by: state.uid, byName: (state.me.displayName || '').slice(0, 60), at: serverTimestamp() });
    $('#idForm').reset(); srcBuf = null; $('#iClipBox').hidden = true; m.textContent = ''; toast('Posted. You’ll get a notification when someone answers.');
    view = 'mine'; render();
  } catch (err) { console.error(err); m.textContent = 'Couldn’t post (' + (err?.code || 'error') + ').'; }
  b.disabled = false;
});

// ---------- listening ----------
const clips = new Map();
async function clip(r) {
  if (clips.has(r.id)) return clips.get(r.id);
  const docs = await Promise.all(Array.from({ length: Math.min(4, +r.parts || 0) }, (_, i) => getDoc(doc(db, 'idaudio', `${r.id}-${i}`))));
  const pcs = docs.filter(d => d.exists()).map(d => fromB64(d.data().b64)), n = pcs.reduce((a, p) => a + p.length, 0);
  const buf = ac().createBuffer(1, Math.max(1, n), SR), d = buf.getChannelData(0);
  let o = 0; for (const p of pcs) { for (let i = 0; i < p.length; i++) d[o + i] = p[i] / 32768; o += p.length; }
  clips.set(r.id, buf); return buf;
}

// ---------- rendering ----------
function answerHTML(a, r) {
  const isAsker = state.uid && r.by === state.uid, right = r.solved === a.id, u = safeUrl(a.link), enc = encodeURIComponent;
  return `<li class="ans${right ? ' right' : ''}">
    <div><b>${esc(a.artist)} — ${esc(a.title)}</b>${a.year ? ` <span class="note">(${esc(a.year)})</span>` : ''} ${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">Listen ↗</a>` : ''}
      ${a.note ? `<p class="note" style="margin:2px 0 0">${esc(a.note)}</p>` : ''}
      <div class="note">${byline(a.by, a.byName)}</div></div>
    <div class="row">${right ? `<span class="pill ok">✓ Correct</span><a class="btn alt sm" href="find.html?song=${enc(a.title)}&artist=${enc(a.artist)}">Find owners</a>` : ''}
      ${isAsker && !r.solved ? `<button class="btn sm" type="button" data-accept="${esc(a.id)}" data-req="${esc(r.id)}">✓ This is it</button>` : ''}
      ${state.uid && (a.by === state.uid || state.admin || isAsker) ? `<button class="cdel" type="button" data-adel="${esc(a.id)}" aria-label="Delete answer" title="Delete answer">×</button>` : ''}</div></li>`;
}
function card(r) {
  const as = answers.filter(a => a.req === r.id).sort((x, y) => (y.id === r.solved) - (x.id === r.solved) || ms(x.at) - ms(y.at));
  const u = safeUrl(r.link), mine = r.by === state.uid, formOpen = openForms.has(r.id);
  return `<article class="flip idreq" id="r-${esc(r.id)}">
    <div class="top"><h3 style="margin:0">${esc(r.title)}</h3><span class="pill ${r.solved ? 'ok' : 'warn'}">${r.solved ? 'Solved' : 'Needs an answer'}</span></div>
    ${r.desc ? `<p style="margin:0">${esc(r.desc)}</p>` : ''}
    <div class="row">${+r.parts ? `<button class="btn sm" type="button" data-clip="${esc(r.id)}">▶ Play clip (${esc(r.dur)}s)</button>` : ''}${u ? `<a class="btn alt sm" href="${esc(u)}" target="_blank" rel="noopener">Open link${r.time ? ' at ' + esc(r.time) : ''} ↗</a>` : ''}</div>
    ${as.length ? `<ul class="anslist">${as.map(a => answerHTML(a, r)).join('')}</ul>` : '<p class="note" style="margin:0">No answers yet.</p>'}
    ${!r.solved && !mine ? (formOpen ? `<form class="ansform" data-aform="${esc(r.id)}">
        <input name="artist" maxlength="80" placeholder="Artist" required aria-label="Artist"><input name="title" maxlength="100" placeholder="Song" required aria-label="Song"><input name="year" maxlength="4" inputmode="numeric" placeholder="Year" aria-label="Year">
        <input name="link" type="url" maxlength="300" placeholder="Link (optional)" aria-label="Link"><input name="note" maxlength="300" placeholder="Where in the song (optional)" aria-label="Note">
        <button class="btn sm" type="submit">Suggest</button></form>` : `<button class="btn alt sm" type="button" data-answer="${esc(r.id)}">I know this one</button>`) : ''}
    <div class="row" style="justify-content:space-between"><span class="note">${byline(r.by, r.byName)} · ${new Date(ms(r.at)).toLocaleDateString()}</span>
      <span class="row">${reportBtn('idrequest', r.id, r.by, r.title)}${canDelete(r.by) ? `<button class="btn alt sm danger" type="button" data-rdel="${esc(r.id)}">Delete</button>` : ''}</span></div></article>`;
}
function render() {
  const el = $('#ids');
  document.querySelectorAll('[data-f]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.f === view)));
  if (!fbOk) { el.innerHTML = '<div class="empty">Firebase isn’t configured yet.</div>'; return; }
  // keep half-typed answers across live updates
  el.querySelectorAll('[data-aform]').forEach(f => drafts.set(f.dataset.aform, Object.fromEntries(new FormData(f))));
  const list = reqs.filter(r => view === 'open' ? !r.solved : view === 'solved' ? !!r.solved : r.by === state.uid);
  el.innerHTML = list.length ? list.map(card).join('') : `<div class="empty">${view === 'mine' ? (state.me ? 'You haven’t asked anything yet.' : 'Sign in to see your requests.') : view === 'solved' ? 'Nothing solved yet.' : 'No open requests. Ask the crowd about a sample you can’t place.'}</div>`;
  el.querySelectorAll('[data-aform]').forEach(f => { const d = drafts.get(f.dataset.aform); if (d) for (const [k, v] of Object.entries(d)) if (f.elements[k]) f.elements[k].value = v; });
  if (location.hash.startsWith('#r-') && !render.jumped) { const t = document.getElementById(location.hash.slice(1)); if (t) { render.jumped = true; t.scrollIntoView({ block: 'center' }); t.classList.add('flash'); } }
}

document.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { view = b.dataset.f; render(); }));
$('#ids').addEventListener('click', async e => {
  const c = e.target.closest('[data-clip]');
  if (c) { c.disabled = true; try { play(await clip(reqs.find(r => r.id === c.dataset.clip))); } catch { toast('That clip couldn’t load'); } c.disabled = false; return; }
  const an = e.target.closest('[data-answer]');
  if (an) { if (!state.me) { toast('Sign in to answer'); return; } openForms.add(an.dataset.answer); render(); document.querySelector(`[data-aform="${CSS.escape(an.dataset.answer)}"] input`)?.focus(); return; }
  const ac2 = e.target.closest('[data-accept]');
  if (ac2) {
    const r = reqs.find(x => x.id === ac2.dataset.req), a = answers.find(x => x.id === ac2.dataset.accept);
    if (!r || !a) return;
    try { await updateDoc(doc(db, 'idrequests', r.id), { solved: a.id, solvedBy: a.by }); toast('Marked as solved. Nice digging!'); notify(a.by, 'accepted', `${myName()} marked your answer correct: ${a.artist} — ${a.title}`, `sampleid.html#r-${r.id}`); }
    catch (x) { toast('Couldn’t update (' + (x?.code || 'error') + ')'); }
    return;
  }
  const ad = e.target.closest('[data-adel]');
  if (ad && await confirmDialog('Delete this answer?', 'It will be removed for everyone.')) { try { await deleteDoc(doc(db, 'idanswers', ad.dataset.adel)); } catch (x) { toast('Couldn’t delete (' + (x?.code || 'error') + ')'); } return; }
  const rd = e.target.closest('[data-rdel]');
  if (rd) {
    const r = reqs.find(x => x.id === rd.dataset.rdel);
    if (!r || !await confirmDialog('Delete this request?', `“${r.title}” and its clip will be removed.`)) return;
    try {
      await deleteDoc(doc(db, 'idrequests', r.id));
      for (let i = 0; i < (+r.parts || 0); i++) { try { await deleteDoc(doc(db, 'idaudio', `${r.id}-${i}`)); } catch {} }
      for (const a of answers.filter(x => x.req === r.id)) { try { await deleteDoc(doc(db, 'idanswers', a.id)); } catch {} }
      toast('Request deleted');
    } catch (x) { toast('Couldn’t delete (' + (x?.code || 'error') + ')'); }
  }
});
$('#ids').addEventListener('submit', async e => {
  const f = e.target.closest('[data-aform]'); if (!f) return;
  e.preventDefault();
  if (!await ensureProfile()) return;
  const v = Object.fromEntries(new FormData(f)), r = reqs.find(x => x.id === f.dataset.aform);
  if (v.link && !safeUrl(v.link)) { toast('Links need to start with https://'); return; }
  const btn = f.querySelector('button'); btn.disabled = true;
  try {
    await addDoc(collection(db, 'idanswers'), { req: r.id, artist: String(v.artist).trim().slice(0, 80), title: String(v.title).trim().slice(0, 100), year: String(v.year || '').replace(/\D/g, '').slice(0, 4), link: String(v.link || '').slice(0, 300), note: String(v.note || '').trim().slice(0, 300), by: state.uid, byName: (state.me.displayName || '').slice(0, 60), at: serverTimestamp() });
    openForms.delete(r.id); drafts.delete(r.id); toast('Answer posted');
    notify(r.by, 'answer', `${myName()} thinks “${r.title}” is ${String(v.artist).trim()} — ${String(v.title).trim()}`, `sampleid.html#r-${r.id}`);
    render();
  } catch (x) { console.error(x); toast('Couldn’t post (' + (x?.code || 'error') + ')'); btn.disabled = false; }
});

onUser(render);
onProfiles(render);
if (fbOk) {
  sub(query(collection(db, 'idrequests'), orderBy('at', 'desc'), limit(300)), v => { reqs = v; render(); }, $('#ids'), 'requests');
  sub(query(collection(db, 'idanswers'), orderBy('at', 'desc'), limit(2000)), v => { answers = v; render(); }, null, 'answers');
} else render();
