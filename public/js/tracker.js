// Clearance tracker: private list of sample clearance requests, follow-up reminders and split sheets.
// clearances/<id> = {by, title, track, master, pub, status, followUp, email, notes, split?, at, updatedAt}
import { $, esc, toast, ms, modal, confirmDialog, copy } from './core.js?v=20261201f';
import { db, fbOk, state, onUser, signIn, collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot, query, where, serverTimestamp } from './fb.js?v=20261201f';
import { refreshDue, today } from './notify.js?v=20261201f';

export const STATUSES = ['Idea', 'Request sent', 'Negotiating', 'Cleared', 'Denied', 'Replayed instead', 'Dropped'];
const PILL = { 'Idea': '', 'Request sent': 'warn', 'Negotiating': 'warn', 'Cleared': 'ok', 'Denied': 'red', 'Replayed instead': 'ok', 'Dropped': '' };
const CLOSED = ['Cleared', 'Denied', 'Dropped', 'Replayed instead'];
const box = $('#trk');
let items = [], filter = 'all', unsub = null, loaded = false;
const plusDays = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

onUser(s => {
  unsub && unsub(); unsub = null; items = []; loaded = false;
  if (fbOk && s.uid) {
    unsub = onSnapshot(query(collection(db, 'clearances'), where('by', '==', s.uid)), q => {
      items = q.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b.updatedAt || b.at) - ms(a.updatedAt || a.at));
      loaded = true; render(); maybeNew();
    }, e => { console.error(e); box.innerHTML = '<div class="empty">Your tracker isn’t available right now.</div>'; });
  }
  render();
});

function render() {
  if (!fbOk) { box.innerHTML = '<div class="empty">Firebase isn’t configured yet.</div>'; return; }
  if (!state.ready) return;
  if (!state.me) {
    box.innerHTML = '<div class="card signin-card"><h2 class="h2s">Sign in to use the tracker</h2><p>Your tracker is private: only you can see your requests, notes and split sheets.</p><div class="row"><button class="btn" id="tSignIn" type="button">Sign in with Google</button><button class="btn alt" type="button" data-blanksplit>Make a split sheet without signing in</button></div></div>';
    $('#tSignIn').onclick = signIn;
    return;
  }
  if (!loaded) { box.innerHTML = '<div class="empty">Loading your tracker…</div>'; return; }
  const t = today();
  const due = items.filter(c => c.followUp && c.followUp <= t && !CLOSED.includes(c.status));
  const count = s => items.filter(c => c.status === s).length;
  const list = items.filter(c => filter === 'all' || (filter === 'open' ? !CLOSED.includes(c.status) : c.status === filter));
  box.innerHTML = `
    <div class="trkbar">
      <div class="seg" role="group" aria-label="Filter">
        <button type="button" data-tf="all" aria-pressed="${filter === 'all'}">All ${items.length}</button>
        <button type="button" data-tf="open" aria-pressed="${filter === 'open'}">Open ${items.filter(c => !CLOSED.includes(c.status)).length}</button>
        ${STATUSES.filter(count).map(s => `<button type="button" data-tf="${esc(s)}" aria-pressed="${filter === s}">${esc(s)} ${count(s)}</button>`).join('')}
      </div>
      <div class="row"><button class="btn alt" type="button" data-blanksplit>Blank split sheet</button><button class="btn" type="button" id="tNew">+ New request</button></div>
    </div>
    ${due.length ? `<div class="status warn-box duebox"><b>${due.length} follow-up${due.length > 1 ? 's' : ''} due.</b> ${due.map(c => `<a href="#c-${esc(c.id)}">${esc(c.title)}</a>`).join(' · ')}</div>` : ''}
    ${list.length ? `<div class="trklist">${list.map(card).join('')}</div>`
      : items.length ? '<div class="empty">Nothing with that status.</div>'
      : `<div class="card trkempty"><h2 class="h2s">Track your first clearance</h2><p>Add a sample you want to clear. Note who owns the master (the label) and the composition (the publishers), paste the request you sent, and set a follow-up date. You’ll get a reminder in the bell when it’s due.</p>
         <div class="row"><button class="btn" type="button" id="tNew2">+ New request</button><a class="btn alt" href="find.html">Find a sample’s owners first</a></div></div>`}`;
  $('#tNew')?.addEventListener('click', () => edit());
  $('#tNew2')?.addEventListener('click', () => edit());
  if (location.hash.startsWith('#c-')) document.getElementById(location.hash.slice(1))?.classList.add('flash');
}

function card(c) {
  const t = today(), isDue = c.followUp && c.followUp <= t && !CLOSED.includes(c.status);
  const enc = encodeURIComponent, [song, artist] = String(c.title || '').split(' — ');
  return `<article class="trkcard card${isDue ? ' due' : ''}" id="c-${esc(c.id)}">
    <div class="trktop"><div><h3 style="margin:0">${esc(c.title || 'Untitled sample')}</h3>${c.track ? `<div class="note">For your track “${esc(c.track)}”</div>` : ''}</div><span class="pill ${PILL[c.status] || ''}">${esc(c.status)}</span></div>
    <dl class="trkdl">
      <div><dt>Master (recording)</dt><dd>${esc(c.master || '—')}</dd></div>
      <div><dt>Composition (publishers)</dt><dd>${esc(c.pub || '—')}</dd></div>
      <div><dt>Status</dt><dd><select data-tstatus="${esc(c.id)}" aria-label="Status">${STATUSES.map(s => `<option${s === c.status ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></dd></div>
      <div><dt>Follow up on</dt><dd><input type="date" data-tfollow="${esc(c.id)}" value="${esc(c.followUp || '')}" aria-label="Follow-up date">${isDue ? ' <span class="pill red">Due</span>' : ''}</dd></div>
    </dl>
    ${c.notes ? `<p class="trknotes">${esc(c.notes)}</p>` : ''}
    ${c.split?.rows?.length ? `<p class="note">Split sheet: ${c.split.rows.map(r => `${esc(r.name)} ${esc(r.share)}%`).join(', ')}</p>` : ''}
    <div class="row">
      <button class="btn alt sm" type="button" data-tedit="${esc(c.id)}">Edit</button>
      ${c.email ? `<button class="btn alt sm" type="button" data-tcopy="${esc(c.id)}">Copy request email</button>` : ''}
      <button class="btn alt sm" type="button" data-tsplit="${esc(c.id)}">${c.split ? 'Split sheet' : '+ Split sheet'}</button>
      <a class="btn ghost sm" href="find.html?song=${enc(song || '')}&artist=${enc(artist || '')}">Find owners</a>
      <button class="btn ghost sm danger" type="button" data-tdel="${esc(c.id)}">Delete</button>
    </div></article>`;
}

// ---------- add / edit ----------
async function edit(c = null, prefill = {}) {
  const v = { title: '', track: '', master: '', pub: '', status: 'Idea', followUp: '', email: '', notes: '', ...prefill, ...(c || {}) };
  const f = document.createElement('div'); f.className = 'pform';
  f.innerHTML = `
    <div><label for="cTitle">Sample (song — artist)</label><input id="cTitle" maxlength="120" required value="${esc(v.title)}" placeholder="e.g. Ain’t No Sunshine — Bill Withers"></div>
    <div><label for="cTrack">Your track</label><input id="cTrack" maxlength="80" value="${esc(v.track)}"></div>
    <div class="row2"><div><label for="cMaster">Master owner (label)</label><input id="cMaster" maxlength="120" value="${esc(v.master)}" placeholder="e.g. Sony Music"></div>
      <div><label for="cPub">Publishers</label><input id="cPub" maxlength="160" value="${esc(v.pub)}" placeholder="e.g. Universal Music Publishing"></div></div>
    <div class="row2"><div><label for="cStatus">Status</label><select id="cStatus">${STATUSES.map(s => `<option${s === v.status ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
      <div><label for="cFollow">Follow up on</label><input id="cFollow" type="date" value="${esc(v.followUp)}"></div></div>
    <div><label for="cEmail">Request email you sent (optional)</label><textarea id="cEmail" maxlength="4000" rows="4">${esc(v.email)}</textarea></div>
    <div><label for="cNotes">Notes (optional)</label><textarea id="cNotes" maxlength="2000" rows="3" placeholder="Who you spoke to, quotes, deadlines">${esc(v.notes)}</textarea></div>
    <p class="note perr" role="alert"></p>`;
  f.querySelector('#cStatus').addEventListener('change', e => { if (e.target.value === 'Request sent' && !f.querySelector('#cFollow').value) f.querySelector('#cFollow').value = plusDays(14); });
  let data = null;
  const ok = await modal({ title: c ? 'Edit request' : 'New clearance request', body: f, ok: c ? 'Save' : 'Add to tracker', setup: { validate: () => {
    const g = id => f.querySelector(id).value.trim();
    if (!g('#cTitle')) { f.querySelector('.perr').textContent = 'Name the sample you want to clear.'; return false; }
    data = { title: g('#cTitle').slice(0, 120), track: g('#cTrack').slice(0, 80), master: g('#cMaster').slice(0, 120), pub: g('#cPub').slice(0, 160), status: f.querySelector('#cStatus').value, followUp: g('#cFollow').slice(0, 10), email: f.querySelector('#cEmail').value.slice(0, 4000), notes: g('#cNotes').slice(0, 2000) };
    return true;
  } } });
  if (!ok) return;
  try {
    if (c) await updateDoc(doc(db, 'clearances', c.id), { ...data, updatedAt: serverTimestamp() });
    else await addDoc(collection(db, 'clearances'), { ...data, by: state.uid, at: serverTimestamp(), updatedAt: serverTimestamp() });
    toast(c ? 'Saved' : 'Added to your tracker'); refreshDue();
  } catch (e) { console.error(e); toast('Couldn’t save (' + (e?.code || 'error') + ')'); }
}

// coming from Find owners → "Save to tracker"
let handled = false;
function maybeNew() {
  if (handled || new URLSearchParams(location.search).get('new') !== '1') return;
  handled = true;
  let pre = {};
  try { pre = JSON.parse(sessionStorage.getItem('cs-new-clearance') || '{}'); sessionStorage.removeItem('cs-new-clearance'); } catch {}
  history.replaceState(null, '', 'tracker.html');
  edit(null, { status: pre.email ? 'Request sent' : 'Idea', followUp: pre.email ? plusDays(14) : '', ...pre });
}

// ---------- split sheets ----------
const ROLES = ['Writer', 'Composer', 'Lyricist', 'Producer', 'Sample owner', 'Publisher'];
function rowHTML(r = {}) {
  return `<div class="splitrow">
    <input data-k="name" maxlength="60" placeholder="Legal name" value="${esc(r.name || '')}" aria-label="Name">
    <select data-k="role" aria-label="Role">${ROLES.map(x => `<option${x === r.role ? ' selected' : ''}>${x}</option>`).join('')}</select>
    <input data-k="pro" maxlength="20" placeholder="PRO (BMI, ASCAP…)" value="${esc(r.pro || '')}" aria-label="PRO">
    <input data-k="ipi" maxlength="20" placeholder="IPI / CAE" value="${esc(r.ipi || '')}" aria-label="IPI number">
    <input data-k="pub" maxlength="60" placeholder="Publisher" value="${esc(r.pub || '')}" aria-label="Publisher">
    <input data-k="share" type="number" min="0" max="100" step="0.01" placeholder="%" value="${esc(r.share ?? '')}" aria-label="Share percent">
    <button type="button" class="cdel" data-rm aria-label="Remove">×</button></div>`;
}
async function splitSheet(c = null) {
  const s = c?.split || {};
  const f = document.createElement('div'); f.className = 'pform splitform';
  f.innerHTML = `
    <div class="row2"><div><label for="sSong">Song title</label><input id="sSong" maxlength="80" value="${esc(s.song || c?.track || '')}"></div>
      <div><label for="sDate">Date</label><input id="sDate" type="date" value="${esc(s.date || today())}"></div></div>
    <div><label for="sSample">Samples used</label><input id="sSample" maxlength="160" value="${esc(s.sample || c?.title || '')}" placeholder="Song — artist (and how it’s cleared)"></div>
    <div class="splitrows">${(s.rows?.length ? s.rows : [{}, {}]).map(rowHTML).join('')}</div>
    <div class="row" style="justify-content:space-between"><button class="btn alt sm" type="button" data-addrow>+ Add a person</button><span class="splittotal" aria-live="polite"></span></div>
    <p class="note">Shares are for the composition (the song). Everyone should agree and sign before release. Not legal advice.</p>
    <p class="note perr" role="alert"></p>`;
  const rows = () => [...f.querySelectorAll('.splitrow')].map(r => Object.fromEntries([...r.querySelectorAll('[data-k]')].map(i => [i.dataset.k, i.dataset.k === 'share' ? Math.round((+i.value || 0) * 100) / 100 : i.value.trim()]))).filter(r => r.name || r.share);
  const total = () => { const t = rows().reduce((n, r) => n + (+r.share || 0), 0); const el = f.querySelector('.splittotal'); el.textContent = `Total ${Math.round(t * 100) / 100}%`; el.classList.toggle('bad', Math.abs(t - 100) > 0.01); return t; };
  f.addEventListener('input', total);
  f.addEventListener('click', e => {
    if (e.target.closest('[data-addrow]')) { if (f.querySelectorAll('.splitrow').length < 12) f.querySelector('.splitrows').insertAdjacentHTML('beforeend', rowHTML()); }
    const rm = e.target.closest('[data-rm]'); if (rm) { rm.closest('.splitrow').remove(); total(); }
  });
  setTimeout(total);
  let split = null;
  const ok = await modal({ title: 'Split sheet', body: f, ok: c ? 'Save and print' : 'Print / save as PDF', setup: { validate: () => {
    const r = rows(), err = f.querySelector('.perr');
    if (!r.length) { err.textContent = 'Add at least one person.'; return false; }
    if (r.some(x => !x.name)) { err.textContent = 'Every row needs a name.'; return false; }
    if (Math.abs(total() - 100) > 0.01) { err.textContent = 'Shares need to add up to 100%.'; return false; }
    split = { song: f.querySelector('#sSong').value.trim().slice(0, 80), date: f.querySelector('#sDate').value.slice(0, 10), sample: f.querySelector('#sSample').value.trim().slice(0, 160), rows: r };
    return true;
  } } });
  if (!ok) return;
  if (c) { try { await updateDoc(doc(db, 'clearances', c.id), { split, updatedAt: serverTimestamp() }); } catch (e) { console.error(e); toast('Couldn’t save the split sheet (' + (e?.code || 'error') + ')'); } }
  printSplit(split);
}
function printSplit(s) {
  const area = $('#printArea');
  area.innerHTML = `<div class="sheet"><h1>Split sheet</h1>
    <table class="sheetmeta"><tr><th>Song</th><td>${esc(s.song || '')}</td><th>Date</th><td>${esc(s.date)}</td></tr><tr><th>Samples used</th><td colspan="3">${esc(s.sample || 'None')}</td></tr></table>
    <table class="sheetrows"><thead><tr><th>Name</th><th>Role</th><th>PRO</th><th>IPI / CAE</th><th>Publisher</th><th>Share</th><th>Signature</th></tr></thead>
    <tbody>${s.rows.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.role)}</td><td>${esc(r.pro)}</td><td>${esc(r.ipi)}</td><td>${esc(r.pub)}</td><td>${esc(r.share)}%</td><td class="sig"></td></tr>`).join('')}</tbody></table>
    <p>The people above agree to the composition shares listed for the song named above. Each person should keep a signed copy.</p>
    <p class="small">Made with The Chop Shop. Not legal advice.</p></div>`;
  document.documentElement.classList.add('printing');
  setTimeout(() => { window.print(); setTimeout(() => document.documentElement.classList.remove('printing'), 300); }, 50);
}

// ---------- events ----------
box.addEventListener('click', async e => {
  const tf = e.target.closest('[data-tf]'); if (tf) { filter = tf.dataset.tf; render(); return; }
  const id = x => items.find(c => c.id === x);
  const ed = e.target.closest('[data-tedit]'); if (ed) { edit(id(ed.dataset.tedit)); return; }
  const cp = e.target.closest('[data-tcopy]'); if (cp) { copy(id(cp.dataset.tcopy)?.email || ''); return; }
  const sp = e.target.closest('[data-tsplit]'); if (sp) { splitSheet(id(sp.dataset.tsplit)); return; }
  const dl = e.target.closest('[data-tdel]');
  if (dl) {
    const c = id(dl.dataset.tdel);
    if (c && await confirmDialog('Delete this request?', `“${c.title}” and its notes and split sheet will be removed from your tracker.`)) {
      try { await deleteDoc(doc(db, 'clearances', c.id)); toast('Deleted'); refreshDue(); } catch (x) { toast('Couldn’t delete (' + (x?.code || 'error') + ')'); }
    }
  }
});
document.addEventListener('click', e => { if (e.target.closest('[data-blanksplit]')) splitSheet(null); });
box.addEventListener('change', async e => {
  const st = e.target.closest('[data-tstatus]'), fu = e.target.closest('[data-tfollow]');
  try {
    if (st) {
      const upd = { status: st.value, updatedAt: serverTimestamp() };
      const c = items.find(x => x.id === st.dataset.tstatus);
      if (st.value === 'Request sent' && c && !c.followUp) upd.followUp = plusDays(14);
      await updateDoc(doc(db, 'clearances', st.dataset.tstatus), upd); toast('Status updated'); refreshDue();
    }
    if (fu) { await updateDoc(doc(db, 'clearances', fu.dataset.tfollow), { followUp: fu.value.slice(0, 10), updatedAt: serverTimestamp() }); toast(fu.value ? 'Follow-up set' : 'Follow-up cleared'); refreshDue(); }
  } catch (x) { console.error(x); toast('Couldn’t update (' + (x?.code || 'error') + ')'); }
});
