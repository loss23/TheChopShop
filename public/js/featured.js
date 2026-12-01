// Featured picks: admins hand-pick flips, beats, battle entries, kits and listings for the home page.
// featured/{type}_{ref} = { type, ref, title, by, byName, note, addedBy, at }. Only admins can write (rules).
import { esc, toast, modal } from './core.js?v=20261201m';
import { db, state, doc, setDoc, deleteDoc, serverTimestamp } from './fb.js?v=20261201m';
import { notify } from './notify.js?v=20261201m';

export const FEAT_TYPES = { flip: 'Flip', beat: 'Beat', battleentry: 'Battle entry', kit: 'Kit', listing: 'Beat for sale', starter: 'Starter kit' };
// admins only: a button to feature something (renders nothing for everyone else)
export const featureBtn = (type, ref, title, by = '', byName = '') => state.admin
  ? `<button type="button" class="btn ghost sm feat" data-feature="${esc(type)}" data-ref="${esc(ref)}" data-title="${esc(String(title).slice(0, 80))}" data-by="${esc(by)}" data-byname="${esc(String(byName).slice(0, 60))}" title="Feature this on the home page">★ Feature</button>` : '';
// where a featured item lives on the site
export function featLink(f) {
  const r = encodeURIComponent(f.ref);
  return { flip: `flips.html#flip-${r}`, beat: `beats.html?beat=${r}`, battleentry: `battles.html?b=${encodeURIComponent(String(f.ref).split('_')[0])}`, kit: `library.html?q=${encodeURIComponent(f.title || '')}#browse`, listing: `market.html#L-${r}`, starter: 'library.html#starter' }[f.type] || './';
}
export const playable = t => ['beat', 'battleentry', 'kit', 'listing', 'starter'].includes(t);

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-feature]'); if (!b || !state.admin) return;
  const f = document.createElement('div'); f.className = 'pform';
  f.innerHTML = `<p class="note" style="margin:0">“${esc(b.dataset.title)}” goes in the Featured row on the home page${b.dataset.by && b.dataset.by !== state.uid ? ', and its creator gets a notification' : ''}.</p>
    <div><label for="fNote">Why it’s featured (optional)</label><input id="fNote" maxlength="140" placeholder="e.g. Wild flip of a 1972 soul record"></div>`;
  const ok = await modal({ title: 'Feature this', body: f, ok: '★ Feature it' }); if (!ok) return;
  const type = b.dataset.feature, ref = b.dataset.ref, id = `${type}_${ref}`.slice(0, 140);
  try {
    await setDoc(doc(db, 'featured', id), { type, ref, title: b.dataset.title, by: b.dataset.by, byName: b.dataset.byname, note: f.querySelector('#fNote').value.trim().slice(0, 140), addedBy: state.uid, at: serverTimestamp() });
    if (b.dataset.by && b.dataset.by !== state.uid) notify(b.dataset.by, 'featured', `Your ${FEAT_TYPES[type].toLowerCase()} “${b.dataset.title.slice(0, 50)}” is featured on the home page`, featLink({ type, ref, title: b.dataset.title }));
    toast('Featured on the home page');
  } catch (err) { console.error(err); toast('Couldn’t feature it (' + (err?.code || 'error') + ')'); }
});
export async function unfeature(id) { try { await deleteDoc(doc(db, 'featured', id)); toast('Removed from Featured'); } catch (e) { toast('Couldn’t remove it'); } }
