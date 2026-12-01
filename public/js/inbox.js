// Messages between buyers and sellers about beats on the market.
// msgs/<id> = {from, to, listing, listingTitle, text, read, at}. Only the two people in a conversation can read it.
import { $, esc, toast, ms } from './core.js?v=20261201l';
import { db, fbOk, state, onUser, signIn, collection, doc, addDoc, onSnapshot, query, where, serverTimestamp, writeBatch } from './fb.js?v=20261201l';
import { avatar, handleOf, byline, onProfiles, ensureProfile } from './profiles.js?v=20261201l';
import { notify } from './notify.js?v=20261201l';
import { myName } from './social.js?v=20261201l';

const box = $('#inbox');
let inMsgs = [], outMsgs = [], active = null, unsubs = [], draft = '';
const params = new URLSearchParams(location.search);
const threadKey = (other, listing) => `${other}|${listing || ''}`;

onUser(s => {
  unsubs.forEach(f => f()); unsubs = []; inMsgs = []; outMsgs = [];
  if (fbOk && s.uid) {
    unsubs.push(onSnapshot(query(collection(db, 'msgs'), where('to', '==', s.uid)), q => { inMsgs = q.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, e => console.error(e)));
    unsubs.push(onSnapshot(query(collection(db, 'msgs'), where('from', '==', s.uid)), q => { outMsgs = q.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, e => console.error(e)));
    // "Message seller" from the market: inbox.html?to=<uid>&listing=<id>&title=<title>
    const to = params.get('to');
    if (to && to !== s.uid) active = { other: to, listing: params.get('listing') || '', title: (params.get('title') || '').slice(0, 80) };
  }
  render();
});
onProfiles(render);

function threads() {
  const all = [...inMsgs, ...outMsgs], map = new Map();
  for (const m of all) {
    const other = m.from === state.uid ? m.to : m.from, k = threadKey(other, m.listing);
    const t = map.get(k) || { other, listing: m.listing, title: m.listingTitle, msgs: [], unread: 0 };
    t.msgs.push(m); if (m.to === state.uid && !m.read) t.unread++;
    map.set(k, t);
  }
  for (const t of map.values()) t.msgs.sort((a, b) => ms(a.at) - ms(b.at));
  return [...map.values()].sort((a, b) => ms(b.msgs.at(-1).at) - ms(a.msgs.at(-1).at));
}

function render() {
  if (!fbOk) { box.innerHTML = '<div class="empty">Firebase isn’t configured yet.</div>'; return; }
  if (!state.ready) return;
  if (!state.me) { box.innerHTML = '<div class="card signin-card"><h2 class="h2s">Sign in to see your messages</h2><p>Message sellers about their beats from the market.</p><button class="btn" id="mSignIn" type="button">Sign in with Google</button></div>'; $('#mSignIn').onclick = signIn; return; }
  const ts = threads();
  if (!active && ts.length && innerWidth > 760) active = { other: ts[0].other, listing: ts[0].listing, title: ts[0].title };
  const cur = active && (ts.find(t => threadKey(t.other, t.listing) === threadKey(active.other, active.listing)) || { ...active, msgs: [], unread: 0 });
  const ta = box.querySelector('#replyText'); if (ta) draft = ta.value;
  box.innerHTML = `<div class="inboxgrid${cur ? ' has-thread' : ''}">
    <div class="threads">${ts.length || cur ? [...(cur && !ts.includes(cur) && !ts.some(t => threadKey(t.other, t.listing) === threadKey(cur.other, cur.listing)) ? [cur] : []), ...ts].map(t => `
      <button type="button" class="thread${cur && threadKey(t.other, t.listing) === threadKey(cur.other, cur.listing) ? ' on' : ''}" data-thread="${esc(threadKey(t.other, t.listing))}" data-other="${esc(t.other)}" data-listing="${esc(t.listing || '')}" data-title="${esc(t.title || '')}">
        ${avatar(t.other, '')}<span><b>${esc(handleOf(t.other, 'Producer'))}</b><em>${esc(t.title || 'Beat market')}</em></span>${t.unread ? `<span class="nbadge">${t.unread}</span>` : ''}</button>`).join('')
      : '<p class="note" style="padding:12px">No conversations yet. Press “Message seller” on a beat in the <a href="market.html">market</a>.</p>'}</div>
    <div class="convo">${cur ? `
      <div class="convohead"><button type="button" class="btn ghost sm backbtn" data-back>← All</button>${byline(cur.other, '')}<span class="note">about <a href="market.html${cur.listing ? '#L-' + encodeURIComponent(cur.listing) : ''}">${esc(cur.title || 'a beat')}</a></span></div>
      <div class="msgs" id="msgs">${cur.msgs.length ? cur.msgs.map(m => `<div class="msg ${m.from === state.uid ? 'me' : 'them'}"><p>${esc(m.text)}</p><span class="note">${new Date(ms(m.at)).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></div>`).join('') : '<p class="note">Say hi and ask your question. Pay only through the seller’s checkout link on the listing.</p>'}</div>
      <form class="reply" id="replyForm"><textarea id="replyText" maxlength="1000" rows="2" placeholder="Write a message…" aria-label="Message"></textarea><button class="btn" type="submit">Send</button></form>`
      : '<div class="empty">Pick a conversation.</div>'}</div></div>`;
  const t2 = box.querySelector('#replyText'); if (t2) { t2.value = draft; }
  const list = box.querySelector('#msgs'); if (list) list.scrollTop = list.scrollHeight;
  if (cur && cur.unread) markRead(cur);
}

let marking = false;
async function markRead(t) {
  if (marking) return; marking = true;
  const b = writeBatch(db);
  t.msgs.filter(m => m.to === state.uid && !m.read).forEach(m => b.update(doc(db, 'msgs', m.id), { read: true }));
  try { await b.commit(); } catch (e) { console.error(e); }
  marking = false;
}

box.addEventListener('click', e => {
  const t = e.target.closest('[data-thread]');
  if (t) { active = { other: t.dataset.other, listing: t.dataset.listing, title: t.dataset.title }; draft = ''; render(); box.querySelector('#replyText')?.focus(); return; }
  if (e.target.closest('[data-back]')) { active = null; render(); }
});
box.addEventListener('keydown', e => { if (e.target.id === 'replyText' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); box.querySelector('#replyForm').requestSubmit(); } });
box.addEventListener('submit', async e => {
  if (e.target.id !== 'replyForm') return;
  e.preventDefault();
  const ta = box.querySelector('#replyText'), text = ta.value.trim();
  if (!text || !active) return;
  if (!await ensureProfile()) return;
  const btn = e.target.querySelector('button'); btn.disabled = true;
  try {
    await addDoc(collection(db, 'msgs'), { from: state.uid, to: active.other, listing: (active.listing || '').slice(0, 64), listingTitle: (active.title || '').slice(0, 80), text: text.slice(0, 1000), read: false, at: serverTimestamp() });
    draft = ''; ta.value = '';
    notify(active.other, 'message', `${myName()} sent you a message about “${active.title || 'a beat'}”`, 'inbox.html');
  } catch (x) { console.error(x); toast(x?.code === 'permission-denied' && state.banned ? 'Your account has been suspended from posting.' : 'Couldn’t send (' + (x?.code || 'error') + ')'); }
  btn.disabled = false;
});
