// Weekly flip challenge: one Discogs record per week (Monday 00:00 UTC), the same record for everyone.
// challenges/dg_<YYYY-MM-DD> stores the pick (older weeks used public-domain 78s at challenges/<YYYY-MM-DD>); entries are flips with challenge = <YYYY-MM-DD>; votes are flip props.
import { $, esc, safeUrl, toast, ms } from './core.js?v=20261201j';
import { db, fbOk, state, onUser, sub, needSignIn, canDelete, collection, doc, getDoc, setDoc, addDoc, deleteDoc, query, orderBy, limit, serverTimestamp } from './fb.js?v=20261201j';
import { byline, onProfiles, ensureProfile } from './profiles.js?v=20261201j';
import { weekStart, addWeeks } from './votes.js?v=20261201j';
import { reportBtn } from './report.js?v=20261201j';
import { saveBtn, myName } from './social.js?v=20261201j';
import { notify } from './notify.js?v=20261201j';
import { markStep } from './progress.js?v=20261201j';
import { mountYT } from './ytpads.js?v=20261201j';
import { discogsToken } from '../crate-config.js?v=20261201j';
import { deleteFlip } from './content.js?v=20261201j';

const wk = d => d.toISOString().slice(0, 10);
const start = weekStart(), thisWeek = wk(start), ends = addWeeks(start, 1);
const enc = encodeURIComponent;
let chal = null, chalErr = '', chalLoading = false, past = [], flips = [], props = [];

const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
// ---------- Discogs pick ----------
// Seeded by the week, a fixed sequence of release IDs is tried in order; the first sample-friendly release
// (soul, funk, jazz, Latin, reggae, blues, world, soundtrack… from 1950–1995) with a YouTube video wins.
// Everyone tries the same sequence, so everyone gets the same record; the first signed-in visitor stores it.
const DG = 'https://api.discogs.com', MAXID = 30000000, TRIES = 200;
const GOOD = new Set(['Funk / Soul', 'Jazz', 'Latin', 'Reggae', 'Blues', 'Folk, World, & Country', 'Stage & Screen']);
// Rock and Pop only count with a style producers actually sample
const GROOVY = new Set(['Psychedelic Rock', 'Psychedelic', 'Prog Rock', 'Soft Rock', 'Folk Rock', 'Blues Rock', 'Jazz-Rock', 'Country Rock', 'Funk', 'Soul', 'Disco', 'Easy Listening', 'Lounge', 'Vocal', 'Ballad', 'Chanson', 'Bossa Nova', 'Exotica', 'Library', 'Soundtrack', 'Score', 'Space-Age', 'Rhythm & Blues', 'Doo Wop', 'Beat', 'AOR', 'Yacht Rock', 'City Pop', 'Kayōkyoku', 'Baroque Pop', 'Sunshine Pop', 'Chamber Pop']);
const BAD = new Set(['Hip Hop', 'Non-Music', 'Children\'s']);
const TOKEN_RE = /^[A-Za-z0-9]{20,60}$/;
const dgToken = () => { let t = ''; try { t = localStorage.getItem('discogsToken') || ''; } catch {} return TOKEN_RE.test(t) ? t : (TOKEN_RE.test(discogsToken || '') ? discogsToken : ''); };
const NET = { net: true };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clean = s => String(s || '').replace(/\s\(\d+\)$/, '').replace(/\*$/, '').trim();
const ytOf = u => (String(u || '').match(/(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/)([\w-]{11})/) || [])[1] || '';
async function release(id) {
  for (let a = 0; a < 4; a++) {
    const t = dgToken(), r = await fetch(`${DG}/releases/${id}${t ? '?token=' + t : ''}`).catch(() => null);
    if (!r) return NET;   // network error (offline, blocked, Discogs down)
    if (r.status === 429) { await sleep(3000 + a * 3000); continue; }   // Discogs rate limit (25/min without a token)
    return r.ok ? r.json().catch(() => null) : null;
  }
  return null;
}
function suits(d) {
  const g = d.genres || [], y = +d.year || 0, v = (d.videos || []).map(x => ytOf(x.uri)).find(Boolean);
  const st = d.styles || [], fits = g.some(x => GOOD.has(x)) || (g.some(x => x === 'Rock' || x === 'Pop') && st.some(x => GROOVY.has(x)));
  if (!v || y < 1950 || y > 1995 || g.some(x => BAD.has(x)) || !fits) return null;
  return {
    src: 'discogs', release: String(d.id), video: v,
    title: String(d.title || 'Untitled').slice(0, 120),
    artist: clean((d.artists || []).map(a => clean(a.anv || a.name) + (a.join ? ` ${a.join} ` : '')).join('').replace(/\s+/g, ' ') || d.artists_sort).slice(0, 120),
    year: String(y), label: clean((d.labels || [])[0]?.name).slice(0, 80),
    genre: [...(d.styles || []), ...g].slice(0, 4).join(', ').slice(0, 120),
  };
}
async function pickFor(week, onProgress = () => {}) {
  const cached = (() => { try { return JSON.parse(localStorage.getItem('chal-' + week) || 'null'); } catch { return null; } })();
  if (cached && cached.src === 'discogs') return cached;
  const h = hash('chopshop-discogs-' + week), ids = Array.from({ length: TRIES }, (_, k) => 1 + ((h + Math.imul(k, 2654435761)) >>> 0) % MAXID);
  const batch = dgToken() ? 6 : 5;
  for (let i = 0; i < ids.length; i += batch) {
    onProgress(i);
    const got = await Promise.all(ids.slice(i, i + batch).map(release));   // checked in order, so everyone lands on the same one
    if (got.every(d => d === NET)) throw Object.assign(new Error('Discogs unreachable'), { net: true });
    for (const d of got) { const p = d && d !== NET && suits(d); if (p) { try { localStorage.setItem('chal-' + week, JSON.stringify(p)); } catch {} return p; } }
  }
  throw new Error('no suitable record');
}

async function loadChallenge() {
  if (chalLoading) return;
  chalLoading = true;
  try {
    const s = fbOk ? await getDoc(doc(db, 'challenges', 'dg_' + thisWeek)) : null;
    if (s && s.exists()) { chal = s.data(); render(); return; }
    const pick = await pickFor(thisWeek, n => { $('#chal').innerHTML = `<div class="empty">Digging through Discogs for this week’s record… ${n ? `(${n} checked)` : ''}</div>`; });
    chal = pick;
    render();
    // the first signed-in visitor of the week stores the pick, so it can't drift
    if (fbOk && state.uid && !state.banned) {
      try { await setDoc(doc(db, 'challenges', 'dg_' + thisWeek), { ...pick, by: state.uid, at: serverTimestamp() }); }
      catch { const again = await getDoc(doc(db, 'challenges', 'dg_' + thisWeek)); if (again.exists()) { chal = again.data(); render(); } }
    }
  } catch (e) { console.warn('Weekly challenge:', e?.message || e); chalErr = 'Couldn’t reach Discogs to pick this week’s record. Try again in a minute.'; render(); }
}

const left = () => {
  const s = Math.max(0, (ends - Date.now()) / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600);
  return d ? `${d}d ${h}h left` : `${h}h ${Math.floor(s % 3600 / 60)}m left`;
};
const counts = () => { const c = {}, mine = {}; for (const p of props) { c[p.flipId] = (c[p.flipId] || 0) + 1; if (p.uid === state.uid) mine[p.flipId] = 1; } return { c, mine }; };

function render() {
  const box = $('#chal');
  if (chalErr) box.innerHTML = `<div class="empty">${esc(chalErr)}</div>`;
  else if (chal) {
    const week = new Date(start).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).toUpperCase();
    box.innerHTML = `<div class="chalrec">
      <img class="chalart" src="https://i.ytimg.com/vi/${enc(chal.video)}/hqdefault.jpg" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
      <div class="chalinfo"><span class="track">WEEK OF ${week} · ${left().toUpperCase()}</span>
        <h2 class="h2s" style="margin:0">${esc(chal.title)}</h2>
        <p class="note" style="margin:4px 0 8px">${esc(chal.artist || 'Unknown artist')}${chal.year ? ' · ' + esc(chal.year) : ''}${chal.label ? ' · ' + esc(chal.label) : ''}</p>
        ${chal.genre ? `<div class="row chaltags">${chal.genre.split(', ').map(g => `<span class="bchip">${esc(g)}</span>`).join('')}</div>` : ''}
        <div class="row" style="margin-top:12px"><a class="btn alt" href="https://www.discogs.com/release/${enc(chal.release)}" target="_blank" rel="noopener">Discogs page ↗</a><a class="btn alt" href="https://www.discogs.com/sell/release/${enc(chal.release)}" target="_blank" rel="noopener">Find the record ↗</a><a class="btn ghost" href="find.html?song=${enc(chal.title)}&artist=${enc(chal.artist || '')}">Who owns it?</a></div>
        <p class="note" style="margin:10px 0 0"><span class="pill warn">Commercial record</span> Flip it for the challenge, but clear the sample before you release your flip commercially. <a href="clear.html">How clearance works</a>.</p></div></div>
      <div class="chalyt" id="chalYT"></div>`;
    mountYT($('#chalYT'), chal.video, { title: chal.title, artist: chal.artist });
  }
  renderEntries();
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
  // dg_<week> = Discogs pick, <week> = older public-domain pick; a Discogs pick replaces an older one for the same week
  const wkOf = p => p.id.replace(/^dg_/, ''), dgWeeks = new Set(past.filter(p => p.id.startsWith('dg_')).map(wkOf));
  const old = past.filter(p => wkOf(p) !== thisWeek && (p.id.startsWith('dg_') || !dgWeeks.has(p.id))).slice(0, 8);
  $('#past').innerHTML = old.length ? old.map(p => {
    const es = flips.filter(f => f.challenge === wkOf(p)).sort((a, b) => (c[b.id] || 0) - (c[a.id] || 0));
    const w = es[0];
    return `<div class="pastcard"><span class="track" style="font-size:18px;margin:0">WEEK OF ${new Date(wkOf(p) + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).toUpperCase()}</span>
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
    type: 'Flip', bpm: '', status: 'Not cleared — practice only', rights: `Weekly challenge flip of “${chal.title}” (${chal.artist || 'Unknown'}${chal.year ? ', ' + chal.year : ''}), Discogs release ${chal.release}. Commercial record: not cleared for release.`.slice(0, 600),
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
