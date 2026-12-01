// Per-user social data shared across pages: follows, saved crates and unread messages.
// Follow and Save buttons can be rendered anywhere with followBtn() / saveBtn(); clicks are handled here.
import { esc, toast, modal } from './core.js?v=20261201h';
import { db, fbOk, state, onUser, signIn, collection, doc, setDoc, deleteDoc, onSnapshot, query, where, serverTimestamp } from './fb.js?v=20261201h';
import { handleOf } from './profiles.js?v=20261201h';
import { notify } from './notify.js?v=20261201h';
import { markStep } from './progress.js?v=20261201h';

const subs = new Set();
export const onSocial = cb => { subs.add(cb); cb(); };
const emit = () => { refreshButtons(); subs.forEach(f => { try { f(); } catch (e) { console.error(e); } }); };
export const myName = () => handleOf(state.uid, state.me?.displayName || 'Someone');

export let following = new Set();
export let saves = [];
export let unreadMsgs = 0;
let unsubs = [];
onUser(s => {
  unsubs.forEach(f => f()); unsubs = []; following = new Set(); saves = []; unreadMsgs = 0;
  if (fbOk && s.uid) {
    unsubs.push(onSnapshot(query(collection(db, 'follows'), where('by', '==', s.uid)), q => { following = new Set(q.docs.map(d => d.data().target)); emit(); }, e => console.error(e)));
    unsubs.push(onSnapshot(query(collection(db, 'saves'), where('by', '==', s.uid)), q => { saves = q.docs.map(d => ({ id: d.id, ...d.data() })); emit(); }, e => console.error(e)));
    unsubs.push(onSnapshot(query(collection(db, 'msgs'), where('to', '==', s.uid)), q => { unreadMsgs = q.docs.filter(d => !d.data().read).length; emit(); }, e => console.error(e)));
  }
  emit();
});

// ---------- follows ----------
export const isFollowing = uid => following.has(uid);
export function followBtn(uid, name = '') {
  if (!fbOk || !uid || uid === state.uid) return '';
  const on = following.has(uid);
  return `<button type="button" class="btn sm ${on ? 'alt' : ''} followbtn" data-follow="${esc(uid)}" data-fname="${esc(name)}" aria-pressed="${on}">${on ? 'Following' : '+ Follow'}</button>`;
}
export async function toggleFollow(uid, name) {
  if (!state.me) { toast('Sign in to follow producers'); signIn(); return; }
  if (state.banned) { toast('Your account has been suspended from posting.'); return; }
  if (uid === state.uid) return;
  const ref = doc(db, 'follows', `${state.uid}_${uid}`);
  try {
    if (following.has(uid)) { await deleteDoc(ref); following.delete(uid); toast('Unfollowed'); }
    else {
      await setDoc(ref, { by: state.uid, target: uid, at: serverTimestamp() });
      following.add(uid); toast(`Following ${name || 'them'}. Their new posts show up in your feed.`);
      notify(uid, 'follow', `${myName()} started following you`, `profile.html?u=${encodeURIComponent(state.uid)}`);
    }
    emit();
  } catch (e) { console.error(e); toast('Couldn’t update ('+(e?.code || 'error')+')'); }
}

// ---------- saved crates ----------
// saves/<uid>_<type>_<id> = {by, type, refId, title, sub, crate, at}. Types: kit | flip | beat | listing.
export const TYPE_NAME = { kit: 'Kit', flip: 'Flip', beat: 'Beat', listing: 'Beat for sale' };
export const savedItem = (type, id) => saves.find(s => s.type === type && s.refId === id);
export const crateNames = () => [...new Set(['Favorites', ...saves.map(s => s.crate).filter(Boolean)])];
export function saveBtn(type, id, title, sub = '') {
  if (!fbOk || !id) return '';
  const s = savedItem(type, id);
  return `<button type="button" class="btn sm ${s ? '' : 'alt'} savebtn" data-save="${esc(type)}" data-sid="${esc(id)}" data-stitle="${esc(String(title || '').slice(0, 80))}" data-ssub="${esc(String(sub || '').slice(0, 80))}" aria-pressed="${!!s}" title="${s ? 'Saved in ' + esc(s.crate) + '. Click to remove.' : 'Save to a crate'}">${s ? '★ Saved' : '☆ Save'}</button>`;
}
export async function toggleSave(type, id, title, sub) {
  if (!state.me) { toast('Sign in to save things to your crates'); signIn(); return; }
  if (state.banned) { toast('Your account has been suspended from posting.'); return; }
  const existing = savedItem(type, id);
  const ref = doc(db, 'saves', `${state.uid}_${type}_${id}`);
  if (existing) {
    try { await deleteDoc(ref); toast(`Removed from ${existing.crate}`); } catch (e) { console.error(e); toast('Couldn’t remove ('+(e?.code || 'error')+')'); }
    return;
  }
  const names = crateNames();
  const f = document.createElement('div'); f.className = 'pform';
  f.innerHTML = `<p class="note" style="margin:0">Save “${esc(title)}” to a crate. Find your crates under your name in the top bar.</p>
    <div class="cratechips" role="radiogroup" aria-label="Crate">${names.map((n, i) => `<label class="chip"><input type="radio" name="crate" value="${esc(n)}"${i === 0 ? ' checked' : ''}> ${esc(n)}</label>`).join('')}</div>
    <div><label for="newCrate">Or start a new crate</label><input id="newCrate" maxlength="40" placeholder="e.g. Drum breaks, Sunday flips"></div>`;
  let crate = names[0];
  const ok = await modal({ title: 'Save to a crate', body: f, ok: 'Save', setup: { validate: () => {
    crate = (f.querySelector('#newCrate').value.trim() || f.querySelector('input[name=crate]:checked')?.value || 'Favorites').slice(0, 40);
    return true;
  } } });
  if (!ok) return;
  try {
    await setDoc(ref, { by: state.uid, type, refId: id, title: String(title || 'Untitled').slice(0, 80), sub: String(sub || '').slice(0, 80), crate, at: serverTimestamp() });
    toast(`Saved to ${crate}`); markStep('save');
  } catch (e) { console.error(e); toast('Couldn’t save ('+(e?.code || 'error')+')'); }
}

// keep every Follow / Save button on the page in step with the data
function refreshButtons() {
  document.querySelectorAll('[data-follow]').forEach(b => { const on = following.has(b.dataset.follow); b.classList.toggle('alt', on); b.setAttribute('aria-pressed', on); b.textContent = on ? 'Following' : '+ Follow'; });
  document.querySelectorAll('[data-save]').forEach(b => { const s = savedItem(b.dataset.save, b.dataset.sid); b.classList.toggle('alt', !s); b.setAttribute('aria-pressed', !!s); b.textContent = s ? '★ Saved' : '☆ Save'; b.title = s ? `Saved in ${s.crate}. Click to remove.` : 'Save to a crate'; });
}
document.addEventListener('click', e => {
  const f = e.target.closest('[data-follow]');
  if (f) { e.preventDefault(); e.stopPropagation(); toggleFollow(f.dataset.follow, f.dataset.fname); return; }
  const s = e.target.closest('[data-save]');
  if (s) { e.preventDefault(); e.stopPropagation(); toggleSave(s.dataset.save, s.dataset.sid, s.dataset.stitle, s.dataset.ssub); }
}, true);
