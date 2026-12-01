// Your crates: things you saved (kits, flips, beats, beats for sale) grouped by crate, plus records from crate digging.
import { $, esc, toast, ms } from './core.js?v=20261201i';
import { db, fbOk, state, onUser, signIn, collection, doc, deleteDoc, updateDoc, onSnapshot, query, where } from './fb.js?v=20261201i';
import { onSocial, saves, crateNames, TYPE_NAME } from './social.js?v=20261201i';

const box = $('#saved');
let digs = [], tab = null, unsub = null;
const enc = encodeURIComponent;
const href = s => s.type === 'kit' ? `library.html?q=${enc(s.title)}#browse` : s.type === 'flip' ? `flips.html?q=${enc(s.title)}` : s.type === 'beat' ? `beats.html?beat=${enc(s.refId)}` : `market.html#L-${enc(s.refId)}`;

onUser(s => {
  unsub && unsub(); unsub = null; digs = [];
  if (fbOk && s.uid) unsub = onSnapshot(query(collection(db, 'digs'), where('uid', '==', s.uid)), q => { digs = q.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b.at) - ms(a.at)); render(); }, e => console.error(e));
  render();
});
onSocial(render);

function render() {
  if (!fbOk) { box.innerHTML = '<div class="empty">Firebase isn’t configured yet.</div>'; return; }
  if (!state.ready) return;
  if (!state.me) { box.innerHTML = '<div class="card signin-card"><h2 class="h2s">Sign in to see your crates</h2><p>Hit ☆ Save on any kit, flip or beat to keep it here.</p><button class="btn" id="sSignIn" type="button">Sign in with Google</button></div>'; $('#sSignIn').onclick = signIn; return; }
  const names = crateNames().filter(n => saves.some(s => s.crate === n));
  const tabs = [...names, ...(digs.length ? ['Records'] : [])];
  if (!tabs.length) { box.innerHTML = '<div class="card"><h2 class="h2s">Nothing saved yet</h2><p>Press ☆ Save on a kit in the <a href="library.html#browse">library</a>, a flip on the <a href="flips.html">flips board</a>, or a beat on the <a href="market.html">market</a>. You can sort them into crates like “Drum breaks” or “Sunday flips”.</p></div>'; return; }
  if (!tabs.includes(tab)) tab = tabs[0];
  const list = tab === 'Records' ? [] : saves.filter(s => s.crate === tab).sort((a, b) => ms(b.at) - ms(a.at));
  box.innerHTML = `<div class="seg cratetabs" role="tablist">${tabs.map(t => `<button type="button" role="tab" data-tab="${esc(t)}" aria-selected="${t === tab}" aria-pressed="${t === tab}">${esc(t)} <span class="count">${t === 'Records' ? digs.length : saves.filter(s => s.crate === t).length}</span></button>`).join('')}</div>
    <div class="feedlist" style="margin-top:16px">${tab === 'Records' ? digs.map(d => { const r = d.rec || {}; return `<article class="feeditem"><span class="pill">Record</span><div><h3>${esc(r.title || 'Untitled')}</h3><div class="note">${esc(r.artist || '')}${r.year ? ' · ' + esc(r.year) : ''}</div></div>
        <div class="row"><a class="btn alt sm" href="crate.html">Crate digging</a><a class="btn alt sm" href="find.html?song=${enc(r.title || '')}&artist=${enc(r.artist || '')}">Find owners</a></div></article>`; }).join('')
      : list.map(s => `<article class="feeditem"><span class="pill">${esc(TYPE_NAME[s.type] || s.type)}</span><div><h3><a href="${esc(href(s))}">${esc(s.title)}</a></h3>${s.sub ? `<div class="note">${esc(s.sub)}</div>` : ''}</div>
        <div class="row"><select data-move="${esc(s.id)}" aria-label="Move to crate">${crateNames().map(n => `<option${n === s.crate ? ' selected' : ''}>${esc(n)}</option>`).join('')}<option value="__new">New crate…</option></select>
        <button class="btn ghost sm danger" type="button" data-unsave="${esc(s.id)}">Remove</button></div></article>`).join('')}</div>`;
}

box.addEventListener('click', async e => {
  const t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; render(); return; }
  const u = e.target.closest('[data-unsave]');
  if (u) { try { await deleteDoc(doc(db, 'saves', u.dataset.unsave)); toast('Removed'); } catch (x) { toast('Couldn’t remove (' + (x?.code || 'error') + ')'); } }
});
box.addEventListener('change', async e => {
  const m = e.target.closest('[data-move]'); if (!m) return;
  let crate = m.value;
  if (crate === '__new') { crate = (prompt('Name the new crate') || '').trim().slice(0, 40); if (!crate) { render(); return; } }
  try { await updateDoc(doc(db, 'saves', m.dataset.move), { crate }); tab = crate; toast(`Moved to ${crate}`); } catch (x) { toast('Couldn’t move (' + (x?.code || 'error') + ')'); }
});
