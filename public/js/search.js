// Site search (Ctrl+K, / or the magnifier in the top bar): pages, producers, kits, flips, beats,
// beats for sale and Sample ID requests. Loads its data the first time it opens.
import { esc } from './core.js?v=20261201n';
import { db, fbOk, collection, getDocs, query, orderBy, limit } from './fb.js?v=20261201n';
import { profiles } from './profiles.js?v=20261201n';

const PAGES = [
  ['How clearance works', 'clear.html', 'The two copyrights, the steps, the myths'],
  ['Find owners', 'find.html', 'Look up a label and publishers, write the request'],
  ['Clearance tracker', 'tracker.html', 'Track your requests, follow-ups and split sheets'],
  ['Sample ID', 'sampleid.html', 'Ask the community where a sample is from'],
  ['Crate digging', 'crate.html', 'Flip through records and chop them on YouTube cue pads'],
  ['Sample library', 'library.html', 'Chop a sample into pads, browse shared kits'],
  ['Key & BPM finder', 'keybpm.html', 'Find the tempo, key and Camelot code of a track or a folder'],
  ['Find similar sounds', 'similar.html', 'Upload a sample and find the closest-sounding chops'],
  ['Beat maker', 'beats.html', 'Sequence drums and chops, export WAV, MIDI or stems'],
  ['Beat battles', 'battles.html', 'Open battles and 1 vs 1 callouts with community voting'],
  ['Weekly challenge', 'challenge.html', 'Everyone flips the same record, picked from Discogs'],
  ['Flips board', 'flips.html', 'What people made from samples'],
  ['Beat market', 'market.html', 'Buy and sell beats outright'],
  ['Charts', 'charts.html', 'The week’s most-propped kits and flips'],
  ['Visualizer', 'visualizer.html', 'Turn a beat into a video for socials'],
  ['Following', 'feed.html', 'New posts from producers you follow'],
  ['Your crates', 'saved.html', 'Things you saved'],
  ['Messages', 'inbox.html', 'Beat market conversations'],
  ['Your profile', 'profile.html', 'Edit your username and picture'],
];

let data = null, loading = null;
function load() {
  if (data) return Promise.resolve(data);
  if (loading) return loading;
  const get = async (col, n) => {
    try { return (await getDocs(query(collection(db, col), orderBy('at', 'desc'), limit(n)))).docs.map(d => ({ id: d.id, ...d.data() })); }
    catch { return []; }
  };
  loading = (fbOk ? Promise.all([get('packs', 300), get('flips', 300), get('listings', 300), get('beats', 200), get('idrequests', 200)]) : Promise.resolve([[], [], [], [], []]))
    .then(([packs, flips, listings, beats, ids]) => (data = { packs, flips, listings, beats, ids }));
  return loading;
}

function find(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (...t) => { const s = t.join(' ').toLowerCase(); return words.every(w => s.includes(w)); };
  const enc = encodeURIComponent;
  const groups = [];
  const add = (name, items) => { if (items.length) groups.push([name, items.slice(0, 5)]); };
  add('Pages', PAGES.filter(p => !words.length || hit(p[0], p[2])).map(p => ({ title: p[0], sub: p[2], href: p[1] })));
  if (!words.length) return groups;
  add('Producers', [...profiles.entries()].filter(([, p]) => p.username && hit(p.username, p.name || '')).map(([uid, p]) => ({ title: '@' + p.username, sub: p.name || 'Producer', href: `profile.html?u=${enc(uid)}` })));
  if (data) {
    add('Kits', data.packs.filter(k => hit(k.name, k.src || '', k.key || '', (k.tags || []).join(' '), k.byName || '')).map(k => ({ title: k.name, sub: `Kit · ${(k.chops || []).length} chops${k.bpm ? ' · ' + k.bpm + ' BPM' : ''}`, href: `library.html?q=${enc(k.name)}#browse` })));
    add('Flips', data.flips.filter(f => hit(f.title, f.sample, f.how || '', f.type || '')).map(f => ({ title: f.title, sub: `${f.type} of ${f.sample}`, href: `flips.html?q=${enc(f.title)}` })));
    add('Beats for sale', data.listings.filter(l => l.status !== 'sold' && hit(l.title, l.genre || '', (l.tags || []).join(' '), l.key || '')).map(l => ({ title: l.title, sub: `Beat market${l.genre ? ' · ' + l.genre : ''}${l.bpm ? ' · ' + l.bpm + ' BPM' : ''}`, href: `market.html#L-${enc(l.id)}` })));
    add('Beats', data.beats.filter(b => hit(b.name)).map(b => ({ title: b.name, sub: `Beat maker pattern · ${b.bpm} BPM`, href: `beats.html?beat=${enc(b.id)}` })));
    add('Sample ID', data.ids.filter(r => hit(r.title, r.desc || '')).map(r => ({ title: r.title, sub: r.solved ? 'Sample ID · solved' : 'Sample ID · help name it', href: `sampleid.html#r-${enc(r.id)}` })));
  }
  return groups;
}

let box = null, input = null, list = null, sel = 0, flat = [], prevFocus = null;
function render() {
  const q = input.value.trim();
  const groups = find(q);
  flat = groups.flatMap(([, items]) => items);
  sel = Math.min(sel, Math.max(0, flat.length - 1));
  let i = 0;
  list.innerHTML = groups.length
    ? groups.map(([name, items]) => `<div class="sgroup"><div class="sgname">${esc(name)}</div>${items.map(it => { const k = i++; return `<a class="sres${k === sel ? ' on' : ''}" href="${esc(it.href)}" role="option" aria-selected="${k === sel}" data-k="${k}"><b>${esc(it.title)}</b><em>${esc(it.sub)}</em></a>`; }).join('')}</div>`).join('')
    : `<p class="note sempty">${data || !q ? 'Nothing matches that. Try fewer words.' : 'Searching…'}</p>`;
}
function close() {
  box.hidden = true;
  document.documentElement.classList.remove('menu-lock');
  prevFocus?.focus?.();
}
export function openSearch() {
  if (!box) {
    box = document.createElement('div');
    box.className = 'searchmodal';
    box.innerHTML = `<div class="searchbox" role="dialog" aria-modal="true" aria-label="Search The Chop Shop">
      <div class="sinput"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m15.5 15.5 5 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
      <input type="search" placeholder="Search kits, flips, beats, producers, pages…" aria-label="Search" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>
      <div class="sresults" role="listbox"></div>
      <p class="note shelp">↑ ↓ to move · Enter to open · Esc to close</p></div>`;
    document.body.appendChild(box);
    input = box.querySelector('input');
    list = box.querySelector('.sresults');
    input.addEventListener('input', () => { sel = 0; render(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(flat.length - 1, sel + 1); render(); list.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); render(); list.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter') { const it = flat[sel]; if (it) { e.preventDefault(); location.href = it.href; close(); } }
    });
    box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    box.addEventListener('click', e => { if (e.target === box) close(); else if (e.target.closest('.sres')) close(); });
  }
  prevFocus = document.activeElement;
  box.hidden = false;
  document.documentElement.classList.add('menu-lock');
  input.value = '';
  sel = 0;
  render();
  input.focus();
  load().then(() => { if (!box.hidden) render(); });
}
