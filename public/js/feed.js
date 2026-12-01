// Following feed: newest kits, flips and beats for sale from producers you follow.
import { $, esc, safeUrl, ms } from './core.js?v=20261201d';
import { db, fbOk, state, onUser, signIn, collection, query, where, getDocs, orderBy, limit } from './fb.js?v=20261201d';
import { byline, onProfiles } from './profiles.js?v=20261201d';
import { onSocial, following, followBtn, saveBtn } from './social.js?v=20261201d';

const box = $('#feed');
let items = [], loadedKey = null, loading = false, suggestions = [];
const enc = encodeURIComponent;

async function load() {
  const targets = [...following].sort();
  const key = state.uid + ':' + targets.join(',');
  if (key === loadedKey || loading) return;
  loading = true; loadedKey = key;
  box.innerHTML = '<div class="empty">Loading your feed…</div>';
  const out = [];
  try {
    for (let i = 0; i < targets.length; i += 30) {
      const chunk = targets.slice(i, i + 30);
      const [k, f, l] = await Promise.all(['packs', 'flips', 'listings'].map(col => getDocs(query(collection(db, col), where('by', 'in', chunk))).catch(() => ({ docs: [] }))));
      k.docs.forEach(d => out.push({ kind: 'kit', id: d.id, ...d.data() }));
      f.docs.forEach(d => out.push({ kind: 'flip', id: d.id, ...d.data() }));
      l.docs.forEach(d => { const x = d.data(); if (x.status !== 'sold') out.push({ kind: 'listing', id: d.id, ...x }); });
    }
    items = out.sort((a, b) => ms(b.at) - ms(a.at)).slice(0, 80);
    if (!targets.length && !suggestions.length) {
      const packs = (await getDocs(query(collection(db, 'packs'), orderBy('at', 'desc'), limit(300)))).docs.map(d => d.data());
      const n = new Map(); packs.forEach(p => { if (p.by && p.by !== state.uid) n.set(p.by, { c: (n.get(p.by)?.c || 0) + 1, name: p.byName }); });
      suggestions = [...n.entries()].sort((a, b) => b[1].c - a[1].c).slice(0, 8).map(([uid, v]) => ({ uid, ...v }));
    }
  } catch (e) { console.error(e); }
  loading = false;
  render();
  if ([...following].sort().join(',') !== targets.join(',')) load();
}

function itemHTML(x) {
  const date = new Date(ms(x.at)).toLocaleDateString();
  if (x.kind === 'kit') return `<article class="feeditem"><span class="pill">Kit</span><div><h3>${esc(x.name)}</h3><div class="note">${(x.chops || []).length} chops${x.bpm ? ' · ' + esc(x.bpm) + ' BPM' : ''} · ${byline(x.by, x.byName)} · ${date}</div></div>
    <div class="row"><a class="btn alt sm" href="library.html?q=${enc(x.name)}#browse">Open</a><a class="btn alt sm" href="beats.html?kit=${enc(x.id)}">Make a beat</a>${saveBtn('kit', x.id, x.name, 'Kit')}</div></article>`;
  if (x.kind === 'flip') { const u = safeUrl(x.link); return `<article class="feeditem"><span class="pill">${x.challenge ? 'Challenge' : 'Flip'}</span><div><h3>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(x.title)}</a>` : esc(x.title)}</h3><div class="note">${esc(x.type)} of ${esc(x.sample)} · ${byline(x.by, x.byName)} · ${date}</div></div>
    <div class="row"><a class="btn alt sm" href="flips.html?q=${enc(x.title)}">View</a>${saveBtn('flip', x.id, x.title, x.sample)}</div></article>`; }
  return `<article class="feeditem"><span class="pill ok">For sale</span><div><h3>${esc(x.title)}</h3><div class="note">${x.genre ? esc(x.genre) + ' · ' : ''}${x.bpm ? esc(x.bpm) + ' BPM · ' : ''}${byline(x.by, x.byName)} · ${date}</div></div>
    <div class="row"><a class="btn alt sm" href="market.html#L-${enc(x.id)}">View</a>${saveBtn('listing', x.id, x.title, 'Beat for sale')}</div></article>`;
}

function render() {
  if (!fbOk) { box.innerHTML = '<div class="empty">Firebase isn’t configured yet.</div>'; return; }
  if (!state.ready) return;
  if (!state.me) { box.innerHTML = '<div class="card signin-card"><h2 class="h2s">Sign in to see your feed</h2><p>Follow producers from their profile pages, and their new kits, flips and beats show up here.</p><button class="btn" id="fSignIn" type="button">Sign in with Google</button></div>'; $('#fSignIn').onclick = signIn; return; }
  if (loading) return;
  if (!following.size) {
    box.innerHTML = `<div class="card"><h2 class="h2s">You’re not following anyone yet</h2><p>Follow producers whose kits and flips you like. Open someone’s profile (click their name anywhere on the site) and press + Follow.</p>
      ${suggestions.length ? `<h3>Producers sharing kits</h3><div class="suggest">${suggestions.map(s => `<div class="sugg">${byline(s.uid, s.name)}<span class="note">${s.c} kit${s.c > 1 ? 's' : ''}</span>${followBtn(s.uid, s.name)}</div>`).join('')}</div>` : ''}</div>`;
    return;
  }
  box.innerHTML = `<p class="note">Following ${following.size} producer${following.size > 1 ? 's' : ''}.</p>` + (items.length ? `<div class="feedlist">${items.map(itemHTML).join('')}</div>` : '<div class="empty">The producers you follow haven’t posted anything yet.</div>');
}

onUser(() => { loadedKey = null; render(); });
onSocial(() => { if (state.me) load(); });
onProfiles(render);
