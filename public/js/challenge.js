// Weekly flip challenge: one public-domain 78 per week (Monday 00:00 UTC), the same record for everyone.
// challenges/<YYYY-MM-DD> stores the pick; entries are flips with challenge = <YYYY-MM-DD>; votes are flip props.
import { $, esc, safeUrl, toast, ms } from './core.js?v=20261201f';
import { db, fbOk, state, onUser, sub, needSignIn, canDelete, collection, doc, getDoc, setDoc, addDoc, deleteDoc, query, orderBy, limit, serverTimestamp } from './fb.js?v=20261201f';
import { byline, onProfiles, ensureProfile } from './profiles.js?v=20261201f';
import { weekStart, addWeeks } from './votes.js?v=20261201f';
import { reportBtn } from './report.js?v=20261201f';
import { saveBtn, myName } from './social.js?v=20261201f';
import { notify } from './notify.js?v=20261201f';
import { markStep } from './progress.js?v=20261201f';
import { putHandoff } from './handoff.js?v=20261201f';
import { PD_RECORDING_YEAR } from './rights.js?v=20261201f';
import { deleteFlip } from './content.js?v=20261201f';

const wk = d => d.toISOString().slice(0, 10);
const start = weekStart(), thisWeek = wk(start), ends = addWeeks(start, 1);
const enc = encodeURIComponent;
let chal = null, chalErr = '', chalLoading = false, past = [], flips = [], props = [];

const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const IAQ = `collection:(georgeblood) AND mediatype:(audio) AND year:[1900 TO ${PD_RECORDING_YEAR}]`;

// Same pick for everyone: the week's date seeds a position in the archive's sorted list.
async function pickFor(week) {
  const base = 'https://archive.org/advancedsearch.php?q=' + enc(IAQ) + '&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&sort[]=identifier+asc&output=json';
  const n = (await fetch(base + '&rows=0').then(r => r.json())).response.numFound;
  if (!n) throw new Error('empty');
  for (let t = 0; t < 4; t++) {
    const k = (hash('chopshop-' + week) + t * 7919) % Math.min(n, 9000);
    const d = (await fetch(base + `&rows=1&page=${k + 1}`).then(r => r.json())).response.docs[0];
    if (!d) continue;
    const m = await fetch(`https://archive.org/metadata/${enc(d.identifier)}`).then(r => r.json());
    const f = (m.files || []).find(x => /\.mp3$/i.test(x.name) && /VBR|MP3/i.test(x.format || '')) || (m.files || []).find(x => /\.mp3$/i.test(x.name));
    if (!f) continue;
    const creator = Array.isArray(d.creator) ? d.creator.join(', ') : (d.creator || '');
    return { ia: String(d.identifier).slice(0, 120), title: String(d.title || 'Untitled').slice(0, 120), artist: String(creator).slice(0, 120), year: String(d.year || '').slice(0, 4), file: String(f.name).slice(0, 200) };
  }
  throw new Error('no playable record');
}

async function loadChallenge() {
  if (chalLoading) return;
  chalLoading = true;
  try {
    const s = fbOk ? await getDoc(doc(db, 'challenges', thisWeek)) : null;
    if (s && s.exists()) { chal = s.data(); render(); return; }
    const pick = await pickFor(thisWeek);
    chal = pick;
    render();
    // the first signed-in visitor of the week stores the pick, so it can't drift
    if (fbOk && state.uid && !state.banned) {
      try { await setDoc(doc(db, 'challenges', thisWeek), { ...pick, by: state.uid, at: serverTimestamp() }); }
      catch { const again = await getDoc(doc(db, 'challenges', thisWeek)); if (again.exists()) { chal = again.data(); render(); } }
    }
  } catch (e) { console.error(e); chalErr = 'Couldn’t reach the Internet Archive to pick this week’s record. Try again in a minute.'; render(); }
}

const fileUrl = c => `https://archive.org/download/${enc(c.ia)}/${String(c.file).split('/').map(enc).join('/')}`;
const left = () => {
  const s = Math.max(0, (ends - Date.now()) / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600);
  return d ? `${d}d ${h}h left` : `${h}h ${Math.floor(s % 3600 / 60)}m left`;
};
const counts = () => { const c = {}, mine = {}; for (const p of props) { c[p.flipId] = (c[p.flipId] || 0) + 1; if (p.uid === state.uid) mine[p.flipId] = 1; } return { c, mine }; };

function render() {
  const box = $('#chal');
  if (chalErr) box.innerHTML = `<div class="empty">${esc(chalErr)}</div>`;
  else if (chal) {
    box.innerHTML = `<div class="chalrec">
      <img class="chalart" src="https://archive.org/services/img/${enc(chal.ia)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
      <div class="chalinfo"><span class="track">WEEK OF ${new Date(start).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).toUpperCase()} · ${left().toUpperCase()}</span>
        <h2 class="h2s" style="margin:0">${esc(chal.title)}</h2>
        <p class="note" style="margin:4px 0 12px">${esc(chal.artist || 'Unknown artist')}${chal.year ? ' · ' + esc(chal.year) : ''} · 78 rpm · <span class="pill ok">Public domain in the US</span></p>
        <audio controls preload="none" src="${esc(fileUrl(chal))}"></audio>
        <div class="row" style="margin-top:12px"><button class="btn hot" type="button" id="cChop">Chop it in the library</button><a class="btn alt" href="${esc(fileUrl(chal))}" download>Download MP3</a><a class="btn ghost" href="https://archive.org/details/${enc(chal.ia)}" target="_blank" rel="noopener">Archive page ↗</a></div>
        <p class="note" id="cMsg" style="margin:8px 0 0">Recordings from ${PD_RECORDING_YEAR} and earlier are public domain in the US, so you can release your flip. Other countries differ; not legal advice.</p></div></div>`;
    $('#cChop').onclick = chopIt;
  }
  renderEntries();
}

async function chopIt() {
  const b = $('#cChop'), m = $('#cMsg');
  b.disabled = true; m.textContent = 'Fetching the record…';
  try {
    const r = await fetch(fileUrl(chal));
    if (!r.ok) throw new Error(r.status);
    await putHandoff(await r.blob(), `${chal.title}.mp3`.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80));
    location.href = 'library.html?from=crate';
  } catch (e) {
    console.error(e);
    m.innerHTML = 'The archive didn’t let the page read the file directly. Use <b>Download MP3</b>, then drop it into the <a href="library.html">library</a>.';
    b.disabled = false;
  }
}

function entryCard(f, rank, c, mine) {
  const u = safeUrl(f.link), own = f.by === state.uid;
  return `<article class="flip" id="flip-${esc(f.id)}"><div class="top"><h3 style="margin:0"><span class="rank">${rank}</span> ${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(f.title)}</a>` : esc(f.title)}</h3></div>
    ${f.how ? `<p style="margin:0">${esc(f.how)}</p>` : ''}
    <div class="row" style="justify-content:space-between"><span class="note">${byline(f.by, f.byName)} · ${new Date(ms(f.at)).toLocaleDateString()}</span>
    <span class="row"><button class="btn ${mine[f.id] ? '' : 'alt'} sm" data-cprop="${esc(f.id)}" aria-pressed="${!!mine[f.id]}" ${own ? 'disabled title="You can’t give props to your own entry"' : ''}>▲ Props ${c[f.id] || 0}</button>${saveBtn('flip', f.id, f.title, 'Weekly challenge entry')}${reportBtn('flip', f.id, f.by, f.title)}${canDelete(f.by) ? `<button class="btn alt sm danger" data-cdel="${esc(f.id)}">Delete</button>` : ''}</span></div></article>`;
}

function renderEntries() {
  const { c, mine } = counts();
  const list = flips.filter(f => f.challenge === thisWeek).sort((a, b) => (c[b.id] || 0) - (c[a.id] || 0) || ms(a.at) - ms(b.at));
  $('#chalCount').textContent = list.length ? `${list.length} ${list.length === 1 ? 'entry' : 'entries'}` : '';
  $('#entries').innerHTML = list.length ? list.map((f, i) => entryCard(f, i + 1, c, mine)).join('') : '<div class="empty">No entries yet. Be the first to flip it.</div>';
  const old = past.filter(p => p.id !== thisWeek).slice(0, 8);
  $('#past').innerHTML = old.length ? old.map(p => {
    const es = flips.filter(f => f.challenge === p.id).sort((a, b) => (c[b.id] || 0) - (c[a.id] || 0));
    const w = es[0];
    return `<div class="pastcard"><span class="track" style="font-size:18px;margin:0">WEEK OF ${new Date(p.id + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).toUpperCase()}</span>
      <b>${esc(p.title)}</b><span class="note">${esc(p.artist || '')}${p.year ? ' · ' + esc(p.year) : ''}</span>
      ${w ? `<div class="winner">🏆 ${safeUrl(w.link) ? `<a href="${esc(safeUrl(w.link))}" target="_blank" rel="noopener">${esc(w.title)}</a>` : esc(w.title)} <span class="note">${byline(w.by, w.byName)} · ${c[w.id] || 0} props</span></div>` : '<span class="note">No entries that week.</span>'}</div>`;
  }).join('') : '<div class="empty">No past challenges yet. This is week one.</div>';
}

$('#entryForm').addEventListener('submit', async e => {
  e.preventDefault();
  const m = $('#eMsg');
  if (!state.me) { needSignIn(m); return; }
  if (!chal) { m.textContent = 'This week’s record hasn’t loaded yet.'; return; }
  if (!$('#eOk').checked) { m.textContent = 'Tick the box to confirm you flipped this week’s record.'; return; }
  if (!await ensureProfile()) { m.textContent = state.banned ? 'Your account has been suspended from posting.' : 'Pick a username first.'; return; }
  const link = $('#eLink').value.trim();
  if (!safeUrl(link)) { m.textContent = 'Add a link to your flip (starting with https://).'; return; }
  const d = {
    title: $('#eTitle').value.trim().slice(0, 80), link: link.slice(0, 300), sample: `${chal.title} — ${chal.artist || 'Unknown'}`.slice(0, 120),
    type: 'Flip', bpm: '', status: 'Pre-cleared source', rights: `Public-domain recording (${chal.year || 'pre-' + (PD_RECORDING_YEAR + 1)}). Weekly challenge, week of ${thisWeek}.`.slice(0, 600),
    how: $('#eHow').value.trim().slice(0, 800), challenge: thisWeek, by: state.uid, byName: (state.me.displayName || '').slice(0, 60), at: serverTimestamp(),
  };
  if (!d.title) { m.textContent = 'Give your flip a title.'; return; }
  const b = $('#eSubmit'); b.disabled = true;
  try { await addDoc(collection(db, 'flips'), d); $('#entryForm').reset(); m.textContent = ''; toast('You’re in! Share the link and collect props.'); markStep('flip'); }
  catch (err) { console.error(err); m.textContent = 'Couldn’t enter (' + (err?.code || 'error') + ').'; }
  b.disabled = false;
});

$('#entries').addEventListener('click', async e => {
  const p = e.target.closest('[data-cprop]'), d = e.target.closest('[data-cdel]');
  if (p) {
    if (!state.me) { toast('Sign in to give props'); return; }
    const fid = p.dataset.cprop, f = flips.find(x => x.id === fid), ref = doc(db, 'props', `${fid}_${state.uid}`), on = p.getAttribute('aria-pressed') === 'true';
    p.disabled = true;
    try {
      if (on) await deleteDoc(ref);
      else { await setDoc(ref, { flipId: fid, uid: state.uid, at: serverTimestamp() }); if (f) notify(f.by, 'props', `${myName()} gave props to your challenge entry “${f.title}”`, 'challenge.html'); }
    } catch { toast('Couldn’t give props'); }
    p.disabled = false;
  }
  if (d) { const f = flips.find(x => x.id === d.dataset.cdel); if (f) await deleteFlip(f, props); }
});

onUser(() => { render(); loadChallenge(); });
onProfiles(renderEntries);
setInterval(() => { if (chal) { const t = document.querySelector('#chal .track'); if (t) t.textContent = t.textContent.replace(/·[^·]*$/, '· ' + left().toUpperCase()); } }, 60000);
if (!fbOk) { $('#entries').innerHTML = '<div class="empty">Firebase isn’t configured yet.</div>'; loadChallenge(); }
else {
  sub(query(collection(db, 'flips'), orderBy('at', 'desc'), limit(500)), v => { flips = v; renderEntries(); }, $('#entries'), 'entries');
  sub(collection(db, 'props'), v => { props = v; renderEntries(); }, null, 'props');
  sub(query(collection(db, 'challenges'), orderBy('at', 'desc'), limit(12)), v => { past = v; renderEntries(); }, null, 'past challenges');
}
