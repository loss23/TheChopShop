// Notifications: comments, props, follows, Sample ID answers, messages and report outcomes.
// notifs/<id> = {to, from, fromName, type, text, link, read, at}. Only the recipient can read them.
// Clearance follow-ups that are due (from the tracker) show up alongside, but aren't stored.
import { esc, ms } from './core.js?v=20261201c';
import { db, fbOk, state, onUser, collection, doc, addDoc, onSnapshot, query, where, serverTimestamp, writeBatch, getDocs } from './fb.js?v=20261201c';

export let notifs = [];
export let due = [];
const subs = new Set();
export const onNotifs = cb => { subs.add(cb); cb(); };
const emit = () => subs.forEach(f => { try { f(); } catch (e) { console.error(e); } });

const CLOSED = ['Cleared', 'Denied', 'Dropped', 'Replayed instead'];
export const today = () => new Date().toISOString().slice(0, 10);

/** Tell `to` about something you did. Silent no-op for yourself, signed-out users or failures. */
export async function notify(to, type, text, link = '') {
  if (!fbOk || !state.uid || !to || to === state.uid) return;
  try {
    await addDoc(collection(db, 'notifs'), {
      to, from: state.uid, fromName: (state.me?.displayName || '').slice(0, 60), type,
      text: String(text || '').slice(0, 140), link: String(link || '').slice(0, 200), read: false, at: serverTimestamp(),
    });
  } catch (e) { console.warn('Notification not sent', e?.code || e); }
}

let unsub = null;
export function refreshDue() {
  if (!fbOk || !state.uid) { due = []; emit(); return; }
  getDocs(query(collection(db, 'clearances'), where('by', '==', state.uid))).then(q => {
    const t = today();
    due = q.docs.map(d => ({ id: d.id, ...d.data() })).filter(c => c.followUp && c.followUp <= t && !CLOSED.includes(c.status));
    emit();
  }).catch(() => {});
}
onUser(s => {
  unsub && unsub(); unsub = null; notifs = []; due = [];
  if (fbOk && s.uid) {
    unsub = onSnapshot(query(collection(db, 'notifs'), where('to', '==', s.uid)), q => {
      notifs = q.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b.at) - ms(a.at)).slice(0, 60);
      emit();
    }, e => console.error(e));
    refreshDue();
  }
  emit();
});

export const unreadCount = () => notifs.filter(n => !n.read).length + due.length;

export async function markAllRead() {
  const un = notifs.filter(n => !n.read);
  if (!un.length) return;
  const b = writeBatch(db);
  un.forEach(n => b.update(doc(db, 'notifs', n.id), { read: true }));
  try { await b.commit(); } catch (e) { console.error(e); }
}

const ICON = { comment: '💬', props: '▲', follow: '＋', answer: '?', accepted: '✓', message: '✉', report: '⚑', due: '⏰' };
export const ago = v => {
  const s = Math.max(0, (Date.now() - ms(v)) / 1000);
  if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm'; if (s < 86400) return Math.floor(s / 3600) + 'h';
  if (s < 604800) return Math.floor(s / 86400) + 'd'; return new Date(ms(v)).toLocaleDateString();
};
const safeLink = l => /^[a-z]+\.html([?#].*)?$/.test(String(l || '')) ? l : '';

/** The list inside the bell's dropdown. */
export function bellList() {
  const items = [
    ...due.map(c => `<a class="nitem due" href="tracker.html#c-${esc(c.id)}"><span class="nic">${ICON.due}</span><span><b>Follow up:</b> ${esc(c.title || 'a clearance request')}<em>Due ${esc(c.followUp)}</em></span></a>`),
    ...notifs.map(n => {
      const l = safeLink(n.link);
      const inner = `<span class="nic">${ICON[n.type] || '•'}</span><span>${esc(n.text)}<em>${ago(n.at)}</em></span>`;
      return l ? `<a class="nitem${n.read ? '' : ' unread'}" href="${esc(l)}">${inner}</a>` : `<div class="nitem${n.read ? '' : ' unread'}">${inner}</div>`;
    }),
  ];
  return items.length ? items.join('') : '<p class="note nempty">Nothing new. Comments, props, follows and replies show up here.</p>';
}
