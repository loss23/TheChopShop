// Beat battles. Open battles: anyone enters until entries close, then the community votes. 1v1 callouts:
// the host names one producer, who has to accept. Entries are 60-second clips stored like market previews
// (22 kHz mono PCM split across battleaudio docs), volume-matched so the loudest beat doesn't win by default.
import { $, esc, safeUrl, toast, modal, ms } from './core.js?v=20261201n';
import { featureBtn } from './featured.js?v=20261201n';
import { embedBtn } from './embedcode.js?v=20261201n';
import { db, fbOk, state, onUser, signIn, canDelete, collection, doc, getDoc, getDocs, setDoc, deleteDoc, updateDoc, onSnapshot, query, where, orderBy, limit, serverTimestamp } from './fb.js?v=20261201n';
import { byline, onProfiles, ensureProfile, handleOf, HANDLE } from './profiles.js?v=20261201n';
import { ac, floatToPCM, toB64, fromB64 } from './audio.js?v=20261201n';
import { reportBtn } from './report.js?v=20261201n';
import { notify } from './notify.js?v=20261201n';
import { deleteBattle, deleteBattleEntry } from './content.js?v=20261201n';
import { starterKits } from './starterkits.js?v=20261201n';
import { bracket, tPhase, roundsOf, roundStart, roundVoteStart, roundEnd, tournamentEnd, matchOf, leaderboard, seasonOf, POINTS } from './battlestats.js?v=20261201n';
import { deleteTournament } from './content.js?v=20261201n';

const SR = 22050, CLIP = 60, PART = 200000, DAY = 86400000, HOUR = 3600000;
let battles = [], allEntries = [], entries = [], votes = [], openId = null, unsubDetail = [], tab = 'live';
const phase = b => { const t = Date.now(); if (b.mode === '1v1' && !b.accepted) return t < b.entryEnd ? 'pending' : 'expired'; return t < b.entryEnd ? 'entries' : t < b.voteEnd ? 'voting' : 'done'; };
const PHASE = { pending: ['Waiting to accept', 'pend'], expired: ['Callout expired', 'done'], entries: ['Taking entries', 'live'], voting: ['Voting', 'vote'], done: ['Finished', 'done'] };
function left(t) {
  const d = t - Date.now(); if (d <= 0) return 'now';
  const D = Math.floor(d / DAY), H = Math.floor(d % DAY / HOUR), M = Math.max(1, Math.floor(d % HOUR / 60000));
  return D ? `${D}d ${H}h` : H ? `${H}h ${M}m` : `${M}m`;
}
const when = b => { const p = phase(b); return p === 'entries' || p === 'pending' ? `Entries close in ${left(b.entryEnd)}` : p === 'voting' ? `Voting ends in ${left(b.voteEnd)}` : `Ended ${new Date(b.voteEnd).toLocaleDateString()}`; };
const versus = b => b.mode === '1v1' ? `${esc(handleOf(b.by, b.byName))} <span class="vs">vs</span> ${esc(handleOf(b.opponent, 'a producer'))}` : 'Open battle';
const entryCount = id => allEntries.filter(e => e.battle === id).length;

// ---------- data ----------
if (fbOk) {
  onSnapshot(query(collection(db, 'battles'), orderBy('at', 'desc'), limit(200)), s => { battles = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, e => { console.error(e); $('#bList').innerHTML = '<div class="empty">Battles couldn’t load. If you run this site, republish firestore.rules.</div>'; });
  onSnapshot(query(collection(db, 'battleentries'), orderBy('at', 'desc'), limit(1000)), s => { allEntries = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, e => console.error(e));
} else $('#bList').innerHTML = '<div class="empty">Firebase isn’t configured on this copy of the site.</div>';
function openBattle(id) {
  if (openId === id) return; unsubDetail.forEach(f => f()); unsubDetail = []; openId = id; entries = []; votes = [];
  if (id && fbOk) {
    unsubDetail.push(onSnapshot(query(collection(db, 'battleentries'), where('battle', '==', id)), s => { entries = s.docs.map(d => ({ id: d.id, ...d.data() })); renderDetail(); }, e => console.error(e)));
    unsubDetail.push(onSnapshot(query(collection(db, 'battlevotes'), where('battle', '==', id)), s => { votes = s.docs.map(d => ({ id: d.id, ...d.data() })); renderDetail(); }, e => console.error(e)));
  }
  stopPlayer(); render();
}
const route = () => { const m = location.hash.match(/^#b-([\w-]+)$/), t = location.hash.match(/^#t-([\w-]+)$/); openTour(t ? t[1] : null); openBattle(m ? m[1] : null); if (m || t) scrollTo({ top: $('#bDetail').offsetTop - 80 }); };
addEventListener('hashchange', route);
{ const q = new URLSearchParams(location.search), b = q.get('b'), t = q.get('t'); if (b && !location.hash) history.replaceState(null, '', '#b-' + b); if (t && !location.hash) history.replaceState(null, '', '#t-' + t); }

// ---------- list ----------
document.querySelectorAll('#bTabs [data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; document.querySelectorAll('#bTabs [data-tab]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); render(); }));
function render() {
  const mineCalls = battles.filter(b => b.mode === '1v1' && b.opponent === state.uid && phase(b) === 'pending');
  $('#bCallouts').hidden = !mineCalls.length;
  $('#bCallouts').innerHTML = mineCalls.map(b => `<div class="callout"><b>${esc(handleOf(b.by, b.byName))} called you out:</b> “${esc(b.title)}”. Entries close in ${left(b.entryEnd)}. <a class="btn sm" href="#b-${esc(b.id)}">See the callout</a></div>`).join('');
  if (tab === 'tours') { renderTourList(); renderTabCounts(); renderDetail(); return; }
  if (tab === 'board') { renderBoard(); renderTabCounts(); renderDetail(); return; }
  const groups = { live: ['entries', 'pending'], voting: ['voting'], done: ['done', 'expired'], mine: null };
  const list = battles.filter(b => tab === 'mine' ? (b.by === state.uid || b.opponent === state.uid || allEntries.some(e => e.battle === b.id && e.by === state.uid)) : groups[tab].includes(phase(b)))
    .sort((a, b) => tab === 'done' ? b.voteEnd - a.voteEnd : tab === 'voting' ? a.voteEnd - b.voteEnd : a.entryEnd - b.entryEnd);
  renderTabCounts();
  if (fbOk) $('#bList').innerHTML = list.length ? list.map(card).join('') : `<div class="empty">${{ live: 'No battles are taking entries right now. <b>Start one</b>, open to everyone or calling out one producer.', voting: 'Nothing is being voted on right now.', done: 'No finished battles yet.', mine: state.uid ? 'You haven’t hosted or entered a battle yet.' : 'Sign in to see your battles.' }[tab]}</div>`;
  renderDetail();
}
function renderTabCounts() {
  const groups = { live: ['entries', 'pending'], voting: ['voting'], done: ['done', 'expired'] };
  document.querySelectorAll('#bTabs [data-tab]').forEach(x => { const k = x.dataset.tab; const n = groups[k] ? battles.filter(b => groups[k].includes(phase(b))).length : k === 'tours' ? tours.filter(t => tPhase(t).phase !== 'done').length : null; x.querySelector('i').textContent = n ? ` ${n}` : ''; });
}
function card(b) {
  const p = phase(b), [label, cls] = PHASE[p], n = entryCount(b.id);
  return `<a class="bcard ${b.id === openId ? 'on' : ''}" href="#b-${esc(b.id)}">
    <div class="brow"><span class="bphase ${cls}">${label}</span><span class="note">${when(b)}</span></div>
    <h3>${esc(b.title)}</h3>
    <div class="bmeta">${b.mode === '1v1' ? `<span class="bvs">${versus(b)}</span>` : `<span>Hosted by ${esc(handleOf(b.by, b.byName))}</span>`}</div>
    <div class="brow"><span><b>${n}</b> ${n === 1 ? 'entry' : 'entries'}</span>${b.kit ? `<span class="bchip">Kit: ${esc(b.kitName || 'library kit')}</span>` : ''}${b.sample ? '<span class="bchip">Sample flip</span>' : ''}${b.blind ? '<span class="bchip">Blind vote</span>' : ''}</div>
  </a>`;
}

// ---------- one battle ----------
let seed = 0;
const shuffle = (arr, key) => { let h = 2166136261; for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619); seed = h >>> 0; const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) >>> 0) / 4294967296); return arr.map(v => [rnd(), v]).sort((a, b) => a[0] - b[0]).map(x => x[1]); };
function renderDetail() {
  if (tourId) { renderTourDetail(); return; }
  const box = $('#bDetail'), b = battles.find(x => x.id === openId);
  box.hidden = !openId;
  if (!openId) return;
  if (!b) { box.innerHTML = `<div class="card"><p>${battles.length ? 'This battle was deleted or the link is wrong.' : 'Loading…'}</p><a class="btn alt sm" href="#">Back to battles</a></div>`; return; }
  const p = phase(b), [label, cls] = PHASE[p], me = state.uid, mine = entries.find(e => e.by === me), myVote = votes.find(v => v.by === me);
  const tally = id => votes.filter(v => v.entry === id).length;
  const canEnterNow = p === 'entries' && me && (b.mode === 'open' || me === b.by || me === b.opponent);
  const hideNames = b.blind && p === 'voting';
  let list = entries.slice();
  if (p === 'done') list.sort((x, y) => tally(y.by) - tally(x.by) || ms(x.at) - ms(y.at));
  else if (p === 'voting') list = shuffle(list.sort((x, y) => x.id < y.id ? -1 : 1), b.id + (me || 'guest'));
  const top = p === 'done' && list.length ? tally(list[0].by) : 0, winners = p === 'done' && top ? list.filter(e => tally(e.by) === top) : [];
  const letter = i => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : '');
  const entryHTML = (e, i) => {
    const t = tally(e.by), isMine = e.by === me, voted = myVote && myVote.entry === e.by;
    const who = hideNames && !isMine ? `<span class="banon">Entry ${letter(i)}</span>` : byline(e.by, e.byName);
    const rank = p === 'done' ? `<span class="brank ${winners.includes(e) ? 'win' : ''}">${winners.includes(e) ? '★' : i + 1}</span>` : '';
    return `<article class="bentry ${winners.includes(e) ? 'winner' : ''}" data-e="${esc(e.id)}">
      ${rank}<button class="bplay" type="button" data-play="${esc(e.id)}" aria-label="Play ${esc(e.title)}">▶</button>
      <div class="bemain"><div class="betitle"><b>${esc(e.title)}</b>${isMine ? ' <span class="bchip">your entry</span>' : ''}</div><div class="bewho">${who}</div>
        ${e.notes ? `<p class="note benotes">${esc(e.notes)}</p>` : ''}
        <div class="bprog" data-seek="${esc(e.id)}"><i></i></div><span class="note btime" data-time="${esc(e.id)}">0:00 / ${fmt(e.dur)}</span></div>
      <div class="beact">
        ${p === 'voting' ? (isMine ? '<span class="note">Can’t vote for yourself</span>' : `<button class="btn sm ${voted ? '' : 'alt'}" type="button" data-vote="${esc(e.by)}" aria-pressed="${!!voted}">${voted ? '✓ Your vote' : 'Vote'}</button>`) : ''}
        ${p === 'done' || (!b.blind && p === 'voting') ? `<span class="bvotes"><b>${t}</b> ${t === 1 ? 'vote' : 'votes'}</span>` : ''}
        ${p === 'voting' || p === 'done' ? embedBtn('battleentry', e.id, e.title) : ''}${p === 'done' ? featureBtn('battleentry', e.id, e.title, e.by, e.byName) : ''}${reportBtn('battleentry', e.id, e.by, e.title)}
        ${(isMine && p === 'entries') || canDelete(b.by) || canDelete(e.by) && !isMine ? `<button class="btn sm ghost danger" type="button" data-del-entry="${esc(e.id)}">Delete</button>` : ''}
      </div></article>`;
  };
  const kitLink = b.kit ? `<a class="btn alt sm" href="beats.html?kit=${encodeURIComponent(b.kit)}">Make a beat with the kit: ${esc(b.kitName || 'battle kit')}</a>` : '';
  const sampleLink = b.sample && safeUrl(b.sample) ? `<a class="btn alt sm" href="${esc(safeUrl(b.sample))}" target="_blank" rel="noopener nofollow ugc">The sample to flip ↗</a>` : '';
  let body = '';
  if (p === 'pending') body = me === b.opponent
    ? `<div class="callout big"><p><b>${esc(handleOf(b.by, b.byName))} called you out.</b> Accept to open the battle. You both get until the entry deadline to post a beat, then the community votes.</p><div class="row"><button class="btn" type="button" id="bAccept">Accept the battle</button><span class="note">To decline, just let it expire.</span></div></div>`
    : `<div class="empty">Waiting for ${esc(handleOf(b.opponent, 'the other producer'))} to accept. The callout expires when entries would close.</div>`;
  else if (p === 'expired') body = '<div class="empty">This callout wasn’t accepted in time.</div>';
  else if (p === 'entries') body = `<div class="bstatus"><b>${entries.length}</b> ${entries.length === 1 ? 'beat is' : 'beats are'} in. Entries stay hidden until voting starts so nobody can copy.</div>${mine ? `<div class="bentries">${entryHTML(mine, 0)}</div>` : ''}`;
  else body = list.length ? `${p === 'done' && winners.length ? `<div class="bwinner">★ ${winners.length > 1 ? 'Tie! ' + winners.map(w => esc(handleOf(w.by, w.byName))).join(' and ') + ` share the win with ${top} votes each` : `${esc(handleOf(winners[0].by, winners[0].byName))} wins with “${esc(winners[0].title)}” (${top} ${top === 1 ? 'vote' : 'votes'})`}</div>` : ''}
      ${p === 'voting' ? `<div class="bstatus">${hideNames ? 'Blind vote: names are hidden and the order is shuffled until voting ends. ' : ''}${me ? (myVote ? 'You can change your vote until voting ends.' : 'Listen to every beat, then vote for one.') : 'Sign in to vote.'} <b>${votes.length}</b> ${votes.length === 1 ? 'vote' : 'votes'} so far.</div>` : ''}
      <div class="bentries">${list.map(entryHTML).join('')}</div>` : `<div class="empty">${p === 'done' ? 'Nobody entered this battle.' : 'No entries came in.'}</div>`;
  box.innerHTML = `<div class="bdetail card">
    <div class="row" style="justify-content:space-between"><a class="note" href="#">← All battles</a><span class="row">${reportBtn('battle', b.id, b.by, b.title)}<button class="btn ghost sm" type="button" id="bShare">Copy link</button>${canDelete(b.by) ? '<button class="btn ghost sm danger" type="button" id="bDel">Delete battle</button>' : ''}</span></div>
    <div class="brow" style="margin-top:8px"><span class="bphase ${cls}">${label}</span><span class="note">${when(b)}</span>${p === 'entries' || p === 'pending' ? `<span class="note">· then ${Math.round((b.voteEnd - b.entryEnd) / DAY) || 1} day${Math.round((b.voteEnd - b.entryEnd) / DAY) > 1 ? 's' : ''} of voting</span>` : ''}</div>
    <h2 class="bh">${esc(b.title)}</h2>
    <div class="bmeta">${b.mode === '1v1' ? `<span class="bvs">${versus(b)}</span>` : `Hosted by ${byline(b.by, b.byName)}`}</div>
    ${b.desc ? `<p class="bdesc">${esc(b.desc).replace(/\n/g, '<br>')}</p>` : ''}
    <div class="row">${kitLink}${sampleLink}${canEnterNow ? `<button class="btn" type="button" id="bEnter">${mine ? 'Replace my entry' : 'Enter the battle'}</button>` : ''}${p === 'entries' && !me ? '<button class="btn" type="button" id="bSignIn">Sign in to enter</button>' : ''}${p === 'entries' && me && !canEnterNow ? '<span class="note">Only the two producers in this callout can enter.</span>' : ''}</div>
    ${body}</div>`;
  $('#bShare').onclick = async () => { try { await navigator.clipboard.writeText(location.origin + location.pathname + '?b=' + b.id); toast('Link copied'); } catch { toast('Couldn’t copy'); } };
  $('#bDel') && ($('#bDel').onclick = async () => { if (await deleteBattle(b)) location.hash = ''; });
  $('#bEnter') && ($('#bEnter').onclick = () => enter(b, mine));
  $('#bSignIn') && ($('#bSignIn').onclick = () => signIn());
  $('#bAccept') && ($('#bAccept').onclick = async () => {
    try { await updateDoc(doc(db, 'battles', b.id), { accepted: true }); notify(b.by, 'battle', `${handleOf(me)} accepted your battle “${b.title}”. Game on.`, `battles.html?b=${b.id}`); toast('Battle accepted. Make your beat!'); }
    catch (e) { console.error(e); toast('Couldn’t accept (' + (e?.code || 'error') + ')'); }
  });
  paintPlayer();
}
$('#bDetail').addEventListener('click', async e => {
  const v = e.target.closest('[data-vote]'), d = e.target.closest('[data-del-entry]'), pl = e.target.closest('[data-play]'), sk = e.target.closest('[data-seek]');
  if (v) return vote(v.dataset.vote);
  if (d) { const en = entries.find(x => x.id === d.dataset.delEntry); if (en) await deleteBattleEntry(en); return; }
  if (pl) return togglePlay(pl.dataset.play);
  if (sk && player.id === sk.dataset.seek && player.buf) { const r = sk.getBoundingClientRect(); startAt(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * player.buf.duration); }
});
async function vote(entrant) {
  if (!state.me) { signIn(); return; }
  if (!await ensureProfile()) return;
  const id = `${openId}_${state.uid}`, mine = votes.find(v => v.by === state.uid);
  try {
    if (mine && mine.entry === entrant) { await deleteDoc(doc(db, 'battlevotes', id)); toast('Vote removed'); }
    else { await setDoc(doc(db, 'battlevotes', id), { battle: openId, entry: entrant, by: state.uid, at: serverTimestamp() }); toast(mine ? 'Vote changed' : 'Vote counted'); }
  } catch (e) { console.error(e); toast(e?.code === 'permission-denied' ? 'Voting is closed for this battle.' : 'Couldn’t vote (' + (e?.code || 'error') + ')'); }
}

// ---------- player (one entry at a time) ----------
const player = { id: null, buf: null, src: null, t0: 0, off: 0, raf: 0 };
const cache = new Map();
const findEntry = id => entries.find(x => x.id === id) || tEntries.find(x => x.id === id);
const fmt = s => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;
async function loadEntry(e) {
  if (cache.has(e.id)) return cache.get(e.id);
  const parts = await Promise.all(Array.from({ length: Math.min(8, +e.parts || 1) }, (_, i) => getDoc(doc(db, e.__audio || 'battleaudio', `${e.id}-${i}`))));
  const arrs = parts.filter(s => s.exists()).map(s => fromB64(s.data().b64)), n = arrs.reduce((a, x) => a + x.length, 0);
  if (!n) throw new Error('no audio');
  const buf = ac().createBuffer(1, n, SR), d = buf.getChannelData(0); let o = 0;
  for (const a of arrs) { for (let i = 0; i < a.length; i++) d[o + i] = a[i] / 32768; o += a.length; }
  cache.set(e.id, buf); return buf;
}
function stopPlayer() { try { player.src?.stop(); } catch {} player.src = null; cancelAnimationFrame(player.raf); const id = player.id; player.id = null; player.buf = null; if (id) paintPlayer(id); }
function startAt(off) {
  try { player.src?.stop(); } catch {}
  const c = ac(); c.resume && c.resume(); const s = c.createBufferSource(); s.buffer = player.buf; s.connect(c.destination);
  s.start(0, off); player.src = s; player.t0 = c.currentTime; player.off = off;
  s.onended = () => { if (player.src === s) stopPlayer(); };
  cancelAnimationFrame(player.raf); const loop = () => { paintPlayer(); player.raf = requestAnimationFrame(loop); }; loop();
}
async function togglePlay(id) {
  if (player.id === id) { stopPlayer(); return; }
  stopPlayer(); const e = findEntry(id); if (!e) return;
  player.id = id; const btn = $(`[data-play="${CSS.escape(id)}"]`); if (btn) btn.textContent = '…';
  try { const buf = await loadEntry(e); if (player.id !== id) return; player.buf = buf; startAt(0); }
  catch (err) { console.error(err); player.id = null; toast('That beat couldn’t load'); paintPlayer(id); }
}
function paintPlayer(only) {
  document.querySelectorAll('#bDetail [data-play]').forEach(b => {
    const id = b.dataset.play; if (only && id !== only && id !== player.id) return;
    const on = id === player.id && player.buf, art = b.closest('.bentry'), e = findEntry(id);
    b.textContent = on ? '■' : '▶'; b.setAttribute('aria-pressed', String(!!on)); art?.classList.toggle('playing', !!on);
    const pos = on ? Math.min(player.buf.duration, player.off + ac().currentTime - player.t0) : 0, dur = on ? player.buf.duration : e?.dur || 0;
    const bar = art?.querySelector('.bprog i'); if (bar) bar.style.width = (dur ? pos / dur * 100 : 0) + '%';
    const tm = art?.querySelector('[data-time]'); if (tm) tm.textContent = `${fmt(pos)} / ${fmt(dur)}`;
  });
}

// ---------- start a battle ----------
$('#bNew').addEventListener('click', async () => {
  if (!state.me) { signIn(); return; }
  if (!await ensureProfile()) return;
  let kits = [], starters = [];
  try { starters = await starterKits(); } catch {}
  try { const s = await getDocs(query(collection(db, 'packs'), orderBy('at', 'desc'), limit(200))); kits = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.by === state.uid) - (a.by === state.uid)); } catch {}
  const f = document.createElement('div'); f.className = 'pform';
  f.innerHTML = `<div class="seg light" role="group" aria-label="Battle type"><button type="button" data-mode="open" aria-pressed="true">Open battle</button><button type="button" data-mode="1v1" aria-pressed="false">1 vs 1 callout</button></div>
    <p class="note" id="nModeNote">Anyone can enter. When entries close, the community votes and the most votes wins.</p>
    <div id="nOppRow" hidden><label for="nOpp">Who are you calling out?</label><div class="handle"><span>@</span><input id="nOpp" maxlength="20" autocomplete="off" spellcheck="false" placeholder="username"></div><span class="note">They get a notification and have to accept.</span></div>
    <div><label for="nTitle">Battle name</label><input id="nTitle" maxlength="80" placeholder="e.g. Soul chop showdown"></div>
    <div><label for="nDesc">Rules and details (optional)</label><textarea id="nDesc" maxlength="1000" rows="3" placeholder="e.g. Must use the battle kit. Under 90 BPM. No vocals."></textarea></div>
    <div class="row2"><div><label for="nEnt">Entries close after</label><select id="nEnt"><option value="1">1 day</option><option value="3">3 days</option><option value="7" selected>1 week</option><option value="14">2 weeks</option></select></div>
      <div><label for="nVote">Then voting runs for</label><select id="nVote"><option value="1">1 day</option><option value="3" selected>3 days</option><option value="7">1 week</option></select></div></div>
    <div><label for="nKit">Battle kit (optional)</label><select id="nKit"><option value="">None: producers can use anything</option>${starters.length ? `<optgroup label="Chop Shop starter kits (royalty-free)">${starters.map(k => `<option value="${esc(k.id)}">${esc(k.name)} · ${esc(k.key)}</option>`).join('')}</optgroup>` : ''}${kits.length ? `<optgroup label="Library kits">${kits.map(k => `<option value="${esc(k.id)}">${esc(k.name)}${k.by === state.uid ? ' (yours)' : ` · ${esc(handleOf(k.by, k.byName))}`}</option>`).join('')}</optgroup>` : ''}</select><span class="note">Everyone gets a "Make a beat with the kit" button.</span></div>
    <div><label for="nSample">Sample to flip (optional link)</label><input id="nSample" maxlength="300" placeholder="https://www.youtube.com/watch?v=… or an archive.org record"></div>
    <label class="chk"><input type="checkbox" id="nBlind" checked> Blind voting: hide names and shuffle the order until voting ends</label>
    <p class="note perr" role="alert"></p>`;
  let mode = 'open';
  f.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { mode = b.dataset.mode; f.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); f.querySelector('#nOppRow').hidden = mode !== '1v1'; f.querySelector('#nModeNote').textContent = mode === 'open' ? 'Anyone can enter. When entries close, the community votes and the most votes wins.' : 'Just you and one other producer. They have to accept, then you both post a beat and the community votes.'; }));
  f.querySelector('#nOpp').addEventListener('input', e => { e.target.value = e.target.value.toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_]/g, ''); });
  const err = f.querySelector('.perr');
  await modal({ title: 'Start a beat battle', body: f, ok: 'Start the battle', setup: { validate: async () => {
    const title = f.querySelector('#nTitle').value.trim(); if (!title) { err.textContent = 'Give the battle a name.'; return false; }
    let opponent = '';
    if (mode === '1v1') {
      const h = f.querySelector('#nOpp').value.trim(); if (!HANDLE.test(h)) { err.textContent = 'Type the username of the producer you’re calling out.'; return false; }
      try { const u = await getDoc(doc(db, 'usernames', h)); if (!u.exists()) { err.textContent = `There’s no @${h} on The Chop Shop.`; return false; } opponent = u.data().uid; } catch { err.textContent = 'Couldn’t look that username up.'; return false; }
      if (opponent === state.uid) { err.textContent = 'You can’t call yourself out.'; return false; }
    }
    const sample = f.querySelector('#nSample').value.trim(); if (sample && !/^https:\/\/\S+$/.test(sample)) { err.textContent = 'The sample link should start with https://'; return false; }
    const kitId = f.querySelector('#nKit').value, kit = kits.find(k => k.id === kitId) || starters.find(k => k.id === kitId);
    const entryEnd = Date.now() + (+f.querySelector('#nEnt').value) * DAY, voteEnd = entryEnd + (+f.querySelector('#nVote').value) * DAY;
    const id = 'B' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    try {
      await setDoc(doc(db, 'battles', id), { title: title.slice(0, 80), desc: f.querySelector('#nDesc').value.trim().slice(0, 1000), kit: kitId, kitName: kit ? String(kit.name).slice(0, 80) : '', sample, mode, opponent, accepted: false, blind: f.querySelector('#nBlind').checked, entryEnd, voteEnd, by: state.uid, byName: (state.me.displayName || '').slice(0, 60), at: serverTimestamp() });
      if (opponent) notify(opponent, 'battle', `${handleOf(state.uid)} called you out to a beat battle: “${title.slice(0, 60)}”`, `battles.html?b=${id}`);
      toast(mode === '1v1' ? 'Callout sent' : 'Battle started'); location.hash = 'b-' + id; return true;
    } catch (e) { console.error(e); err.textContent = 'Couldn’t start the battle (' + (e?.code || 'error') + '). If this keeps happening, republish firestore.rules.'; return false; }
  } } });
});

// ---------- enter ----------
const battleTarget = b => ({
  title: `Enter “${b.title}”`, deadline: b.entryEnd, id: `${b.id}_${state.uid}`, audio: 'battleaudio', audioExtra: { battle: b.id }, entryColl: 'battleentries', entryExtra: { battle: b.id },
  removeExisting: ex => deleteBattleEntry(ex, { force: true }),
  after: ex => { if (b.by !== state.uid && !ex) notify(b.by, 'battle', `${handleOf(state.uid)} entered your battle “${b.title.slice(0, 60)}”`, `battles.html?b=${b.id}`); toast('You’re in! Voting opens when entries close.'); },
});
async function enter(b, existing, tg = battleTarget(b)) {
  if (!await ensureProfile()) return;
  let buf = null, start = 0, audition = null;
  const f = document.createElement('div'); f.className = 'pform';
  f.innerHTML = `<div class="drop" id="eDrop" tabindex="0" role="button"><b>Choose your beat</b> (WAV, MP3, M4A…)<br><span class="note">Up to 60 seconds is used. Pick the best part below.</span></div><input type="file" id="eFile" accept="audio/*" hidden>
    <div id="eWin" hidden><div class="simwave"><canvas id="eWave"></canvas></div><div class="row"><label for="eStart" style="margin:0">Start at <b id="eStartV">0:00</b></label><input id="eStart" type="range" min="0" max="0" step="0.5" value="0" style="flex:1"><button class="btn alt sm" type="button" id="eHear">▶ Hear it</button></div><span class="note" id="eInfo"></span></div>
    <div><label for="eTitle">Beat title</label><input id="eTitle" maxlength="80"></div>
    <div><label for="eNotes">Notes (optional)</label><input id="eNotes" maxlength="300" placeholder="What you flipped, gear, anything"></div>
    ${existing ? '<p class="note">This replaces your current entry.</p>' : ''}
    <label class="chk"><input type="checkbox" id="eOk"> I made this beat and have the right to share it here</label>
    <p class="note perr" role="alert"></p>`;
  const err = f.querySelector('.perr'), fileIn = f.querySelector('#eFile'), sl = f.querySelector('#eStart');
  f.querySelector('#eDrop').onclick = () => fileIn.click();
  const stopAud = () => { try { audition?.stop(); } catch {} audition = null; f.querySelector('#eHear').textContent = '▶ Hear it'; };
  const draw = () => {
    const c = f.querySelector('#eWave'), W = c.clientWidth, H = c.clientHeight, dpr = devicePixelRatio || 1; if (!W || !buf) return;
    c.width = W * dpr; c.height = H * dpr; const g = c.getContext('2d'); g.scale(dpr, dpr); g.fillStyle = '#1a0f07'; g.fillRect(0, 0, W, H);
    const d = buf.duration, x0 = start / d * W, x1 = Math.min(d, start + CLIP) / d * W; g.fillStyle = 'rgba(233,169,42,.3)'; g.fillRect(x0, 0, x1 - x0, H);
    const m = buf.getChannelData(0), spp = m.length / W; g.fillStyle = '#f1e6cf';
    for (let x = 0; x < W; x++) { let p = 0; const s = Math.floor(x * spp); for (let i = s; i < s + spp; i += 16) p = Math.max(p, Math.abs(m[i] || 0)); g.fillRect(x, H / 2 - p * H * .46, 1, Math.max(1, p * H * .92)); }
  };
  fileIn.onchange = async () => {
    const file = fileIn.files[0]; if (!file) return; stopAud();
    try { buf = await ac().decodeAudioData(await file.arrayBuffer()); } catch { err.textContent = 'Couldn’t read that file. Try WAV or MP3.'; return; }
    err.textContent = ''; start = 0; sl.max = String(Math.max(0, Math.floor(buf.duration - CLIP))); sl.value = '0'; sl.disabled = buf.duration <= CLIP;
    f.querySelector('#eWin').hidden = false; f.querySelector('#eDrop').innerHTML = `<b>${esc(file.name.slice(0, 50))}</b><br><span class="note">Click to choose a different file</span>`;
    f.querySelector('#eInfo').textContent = `${buf.duration.toFixed(1)} s${buf.duration > CLIP ? ` · ${CLIP} s of it goes in the battle` : ''}`;
    const t = f.querySelector('#eTitle'); if (!t.value) t.value = file.name.replace(/\.[^.]+$/, '').slice(0, 80);
    requestAnimationFrame(draw);
  };
  sl.oninput = () => { start = +sl.value; f.querySelector('#eStartV').textContent = fmt(start); draw(); if (audition) { stopAud(); f.querySelector('#eHear').click(); } };
  f.querySelector('#eHear').onclick = () => { if (!buf) return; if (audition) { stopAud(); return; } const c = ac(); c.resume && c.resume(); audition = c.createBufferSource(); audition.buffer = buf; audition.connect(c.destination); audition.start(0, start, Math.min(CLIP, buf.duration - start)); audition.onended = stopAud; f.querySelector('#eHear').textContent = '■ Stop'; };
  await modal({ title: existing ? 'Replace your entry' : tg.title, body: f, ok: 'Submit my beat', setup: { validate: async () => {
    if (!buf) { err.textContent = 'Choose your beat first.'; return false; }
    const title = f.querySelector('#eTitle').value.trim(); if (!title) { err.textContent = 'Give your beat a title.'; return false; }
    if (!f.querySelector('#eOk').checked) { err.textContent = 'Confirm the beat is yours to share.'; return false; }
    if (Date.now() >= tg.deadline) { err.textContent = 'Entries just closed.'; return false; }
    stopAud(); const ok = f.closest('.modal')?.querySelector('button:not(.alt)');
    try {
      err.textContent = 'Preparing your clip…';
      const pcm = await renderClip(buf, start), id = tg.id, parts = Math.ceil(pcm.length / PART);
      if (existing) await tg.removeExisting(existing);
      for (let i = 0; i < parts; i++) { err.textContent = `Uploading ${i + 1} of ${parts}…`; await setDoc(doc(db, tg.audio, `${id}-${i}`), { b64: toB64(pcm.slice(i * PART, (i + 1) * PART)), sr: SR, part: i, ...tg.audioExtra, by: state.uid }); }
      await setDoc(doc(db, tg.entryColl, id), { ...tg.entryExtra, title: title.slice(0, 80), notes: f.querySelector('#eNotes').value.trim().slice(0, 300), parts, dur: +(pcm.length / SR).toFixed(2), by: state.uid, byName: (state.me.displayName || '').slice(0, 60), at: serverTimestamp() });
      cache.delete(id); tg.after(existing); return true;
    } catch (e) { console.error(e); err.textContent = e?.code === 'permission-denied' ? 'Entries are closed for this battle, or the site’s rules need republishing.' : e?.code === 'resource-exhausted' ? 'The database quota is used up for today. Try again tomorrow.' : 'Couldn’t submit (' + (e?.code || 'error') + ').'; if (ok) ok.disabled = false; return false; }
  } } });
  stopAud();
}
// 60 s, mono 22 kHz, short fades, volume-matched to about -14 dB RMS with the peaks kept under 0 dB
async function renderClip(buf, start) {
  const dur = Math.min(CLIP, buf.duration - start), len = Math.round(dur * SR), oc = new OfflineAudioContext(1, len, SR), s = oc.createBufferSource();
  s.buffer = buf; s.connect(oc.destination); s.start(0, start, dur);
  const x = (await oc.startRendering()).getChannelData(0).slice();
  let sum = 0, pk = 0; for (const v of x) { sum += v * v; pk = Math.max(pk, Math.abs(v)); }
  const rms = Math.sqrt(sum / x.length) || 1e-6, g = Math.min(0.2 / rms, 0.97 / (pk || 1));
  const fi = Math.round(SR * 0.01), fo = Math.round(SR * 0.8);
  for (let i = 0; i < x.length; i++) { let v = x[i] * g; if (i < fi) v *= i / fi; if (i > x.length - fo) v *= Math.max(0, (x.length - i) / fo); x[i] = v; }
  return floatToPCM(x);
}

// ================= tournaments =================
let tours = [], allSignups = [], tourId = null, tEntries = [], tVotes = [], unsubT = [];
const tSignups = id => allSignups.filter(s => s.t === id);
const tr = t => ({ ...t, signups: tSignups(t.id) });
if (fbOk) {
  onSnapshot(query(collection(db, 'tournaments'), orderBy('at', 'desc'), limit(100)), s => { tours = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, e => console.warn('tournaments', e?.code));
  onSnapshot(query(collection(db, 'tsignups'), limit(3000)), s => { allSignups = s.docs.map(d => ({ id: d.id, ...d.data() })); render(); }, e => console.warn('tsignups', e?.code));
}
function openTour(id) {
  if (tourId === id) return; unsubT.forEach(f => f()); unsubT = []; tourId = id; tEntries = []; tVotes = [];
  if (id && fbOk) {
    unsubT.push(onSnapshot(query(collection(db, 'tentries'), where('t', '==', id)), s => { tEntries = s.docs.map(d => ({ id: d.id, __audio: 'taudio', ...d.data() })); renderDetail(); }, e => console.error(e)));
    unsubT.push(onSnapshot(query(collection(db, 'tvotes'), where('t', '==', id)), s => { tVotes = s.docs.map(d => ({ id: d.id, ...d.data() })); renderDetail(); }, e => console.error(e)));
  }
  stopPlayer(); render();
}
const roundName = (t, r) => { const n = roundsOf(t) - r; return n === 1 ? 'Final' : n === 2 ? 'Semifinals' : n === 3 ? 'Quarterfinals' : `Round of ${2 ** n}`; };
function tStatus(t) {
  const ph = tPhase(t), n = tSignups(t.id).length;
  if (ph.phase === 'signup') return [`Sign-ups open · ${Math.min(n, t.size)}/${t.size}`, 'live', `Sign-ups close in ${left(t.signupEnd)}`];
  if (ph.phase === 'entries') return [`${roundName(t, ph.round)} · posting`, 'live', `Beats due in ${left(roundVoteStart(t, ph.round))}`];
  if (ph.phase === 'voting') return [`${roundName(t, ph.round)} · voting`, 'vote', `Voting ends in ${left(roundEnd(t, ph.round))}`];
  return ['Finished', 'done', `Ended ${new Date(tournamentEnd(t)).toLocaleDateString()}`];
}
function renderTourList() {
  const list = [...tours].sort((a, b) => (tPhase(a).phase === 'done') - (tPhase(b).phase === 'done') || a.signupEnd - b.signupEnd);
  $('#bList').innerHTML = list.length ? list.map(t => { const [label, cls, when2] = tStatus(t), n = tSignups(t.id).length;
    return `<a class="bcard tcard ${t.id === tourId ? 'on' : ''}" href="#t-${esc(t.id)}"><div class="brow"><span class="bphase ${cls}">${label}</span><span class="note">${when2}</span></div>
      <h3>${esc(t.title)}</h3><div class="bmeta">${t.size}-producer bracket · hosted by ${esc(handleOf(t.by, t.byName))}</div>
      <div class="brow"><span><b>${Math.min(n, t.size)}</b> signed up${n > t.size ? ` (+${n - t.size} waitlist)` : ''}</span>${t.kit ? `<span class="bchip">Kit: ${esc(t.kitName || 'kit')}</span>` : ''}<span class="bchip">${Math.round(t.roundLen / DAY) || 1}d rounds</span></div></a>`; }).join('')
    : '<div class="empty">No tournaments yet. <b>Start one</b>: pick a bracket size and the round lengths, and producers sign up.</div>';
}
function tourMatchHTML(t, m, br, { vote = false } = {}) {
  const me = state.uid, myVote = tVotes.find(v => v.round === m.round && v.match === m.match && v.by === me), ph = tPhase(t);
  const showVotes = ph.phase === 'done' || roundEnd(t, m.round) <= Date.now() || (ph.phase === 'voting' && ph.round === m.round);
  const side = (uid, e, v) => {
    if (!uid) return '<div class="tside bye">Bye</div>';
    const win = m.decided && m.winner === uid, lost = m.decided && m.winner !== uid;
    return `<div class="tside ${win ? 'win' : ''} ${lost ? 'lost' : ''}">
      ${e ? `<button class="bplay sm" type="button" data-play="${esc(e.id)}" aria-label="Play">▶</button>` : '<span class="tnob" title="No beat posted">–</span>'}
      <div class="tsmain"><b>${esc(handleOf(uid, (allSignups.find(s => s.by === uid) || {}).byName))}</b>${e ? `<span class="note">${esc(e.title)}</span><div class="bprog" data-seek="${esc(e.id)}"><i></i></div><span class="note btime" data-time="${esc(e.id)}"></span>` : `<span class="note">${roundStart(t, m.round) > Date.now() ? 'Waiting for this round' : 'No beat'}</span>`}</div>
      ${showVotes && e ? `<span class="tv"><b>${v}</b></span>` : ''}
      ${vote && e && uid !== me ? `<button class="btn sm ${myVote && myVote.entry === uid ? '' : 'alt'}" type="button" data-tvote="${esc(uid)}" data-round="${m.round}" data-match="${m.match}">${myVote && myVote.entry === uid ? '✓ Voted' : 'Vote'}</button>` : ''}
    </div>`;
  };
  return `<div class="tmatch">${side(m.a, m.entryA, m.votesA)}<span class="tvs">vs</span>${side(m.b, m.entryB, m.votesB)}${m.decided && m.why && m.why !== 'votes' && m.why !== 'bye' ? `<span class="note twhy">${esc(m.why)}</span>` : ''}</div>`;
}
function renderTourDetail() {
  const box = $('#bDetail'), t = tours.find(x => x.id === tourId); box.hidden = false;
  if (!t) { box.innerHTML = `<div class="card"><p>${tours.length ? 'This tournament was deleted or the link is wrong.' : 'Loading…'}</p><a class="btn alt sm" href="#">Back</a></div>`; return; }
  const me = state.uid, ph = tPhase(t), sups = tSignups(t.id).sort((a, b) => ms(a.at) - ms(b.at)), mine = sups.find(s => s.by === me), inField = mine && sups.indexOf(mine) < t.size;
  const br = bracket(t, sups, tEntries, tVotes), [label, cls, when2] = tStatus(t);
  let action = '';
  if (ph.phase === 'signup') action = me ? (mine ? `<button class="btn alt" type="button" id="tLeave">Leave the tournament</button><span class="note">${inField ? 'You’re in.' : 'You’re on the waitlist.'}</span>` : `<button class="btn" type="button" id="tJoin">Sign up</button>`) : '<button class="btn" type="button" id="tSignIn">Sign in to sign up</button>';
  else if (ph.phase === 'entries') {
    const m = me && matchOf(br, ph.round, me), myE = tEntries.find(e => e.round === ph.round && e.by === me);
    if (m && m.a && m.b) action = `<button class="btn" type="button" id="tEnter">${myE ? 'Replace my beat' : `Post my ${roundName(t, ph.round).toLowerCase()} beat`}</button><span class="note">Due in ${left(roundVoteStart(t, ph.round))}. Your opponent: <b>${esc(handleOf(m.a === me ? m.b : m.a, (sups.find(x => x.by === (m.a === me ? m.b : m.a)) || {}).byName))}</b>.</span>`;
    else if (m) action = '<span class="note">You have a bye this round, so you go straight through.</span>';
  }
  const cur = ph.phase === 'voting' || ph.phase === 'entries' ? br.rounds.find(r => r[0] && r[0].round === ph.round) : null;
  const champ = br.champion;
  box.innerHTML = `<div class="bdetail card">
    <div class="row" style="justify-content:space-between"><a class="note" href="#">← All tournaments</a><span class="row">${reportBtn('tournament', t.id, t.by, t.title)}<button class="btn ghost sm" type="button" id="tShare">Copy link</button>${canDelete(t.by) ? '<button class="btn ghost sm danger" type="button" id="tDel">Delete tournament</button>' : ''}</span></div>
    <div class="brow" style="margin-top:8px"><span class="bphase ${cls}">${label}</span><span class="note">${when2}</span></div>
    <h2 class="bh">${esc(t.title)}</h2>
    <div class="bmeta">${t.size}-producer bracket · hosted by ${byline(t.by, t.byName)} · rounds: ${Math.round(t.roundLen / DAY * 10) / 10}d to post, ${Math.round(t.voteLen / DAY * 10) / 10}d to vote</div>
    ${t.desc ? `<p class="bdesc">${esc(t.desc).replace(/\n/g, '<br>')}</p>` : ''}
    <div class="row">${t.kit ? `<a class="btn alt sm" href="beats.html?kit=${encodeURIComponent(t.kit)}">Make a beat with the kit: ${esc(t.kitName || 'kit')}</a>` : ''}${action}</div>
    ${champ ? `<div class="bwinner">★ ${esc(handleOf(champ, (sups.find(s => s.by === champ) || {}).byName))} wins the tournament</div>` : ''}
    ${ph.phase === 'signup' ? `<div class="bstatus"><b>${Math.min(sups.length, t.size)}</b> of ${t.size} spots filled. The first ${t.size} to sign up get in, seeded by a fixed shuffle. With fewer, top seeds get byes. ${sups.length ? '' : 'Be the first!'}</div>
      <div class="tplayers">${sups.map((s, i) => `<span class="bchip ${i >= t.size ? 'wait' : ''}">${esc(handleOf(s.by, s.byName))}${i >= t.size ? ' · waitlist' : ''}</span>`).join('')}</div>` : ''}
    ${cur && ph.phase === 'voting' ? `<h3 class="tround">${roundName(t, ph.round)}: vote in each match</h3><div class="tmatches">${cur.filter(m => m.a && m.b && m.entryA && m.entryB).map(m => tourMatchHTML(t, m, br, { vote: !!me })).join('') || '<div class="empty">No contested matches this round.</div>'}</div>` : ''}
    ${br.rounds.length ? `<h3 class="tround">Bracket</h3><div class="tbracket">${br.rounds.map(rs => `<div class="tcol"><div class="tcolh">${roundName(t, rs[0].round)}</div><div class="tcolm">${rs.map(m => tourMatchHTML(t, m, br)).join('')}</div></div>`).join('')}</div>`
      : ph.phase !== 'signup' ? '<div class="empty">Not enough producers signed up, so this tournament didn’t run.</div>' : ''}
  </div>`;
  $('#tShare').onclick = async () => { try { await navigator.clipboard.writeText(location.origin + location.pathname + '?t=' + t.id); toast('Link copied'); } catch { toast('Couldn’t copy'); } };
  $('#tDel') && ($('#tDel').onclick = async () => { if (await deleteTournament(t)) location.hash = ''; });
  $('#tSignIn') && ($('#tSignIn').onclick = () => signIn());
  $('#tJoin') && ($('#tJoin').onclick = async () => { if (!await ensureProfile()) return; try { await setDoc(doc(db, 'tsignups', `${t.id}_${me}`), { t: t.id, by: me, byName: (state.me.displayName || '').slice(0, 60), at: serverTimestamp() }); if (t.by !== me) notify(t.by, 'battle', `${handleOf(me)} signed up for your tournament “${t.title.slice(0, 50)}”`, `battles.html?t=${t.id}`); toast(sups.length >= t.size ? 'You’re on the waitlist' : 'You’re in!'); } catch (e) { console.error(e); toast(e?.code === 'permission-denied' ? 'Sign-ups are closed.' : 'Couldn’t sign up'); } });
  $('#tLeave') && ($('#tLeave').onclick = async () => { try { await deleteDoc(doc(db, 'tsignups', `${t.id}_${me}`)); toast('You left the tournament'); } catch { toast('Couldn’t leave'); } });
  $('#tEnter') && ($('#tEnter').onclick = () => { const r = ph.round, myE = tEntries.find(e => e.round === r && e.by === me);
    enter({ title: t.title }, myE, { title: `${roundName(t, r)}: “${t.title}”`, deadline: roundVoteStart(t, r), id: `${t.id}_${r}_${me}`, audio: 'taudio', audioExtra: { t: t.id, round: r }, entryColl: 'tentries', entryExtra: { t: t.id, round: r },
      removeExisting: async ex => { for (let i = 0; i < Math.min(8, +ex.parts || 1); i++) { try { await deleteDoc(doc(db, 'taudio', `${ex.id}-${i}`)); } catch {} } await deleteDoc(doc(db, 'tentries', ex.id)); },
      after: () => toast(`Beat posted. Voting opens in ${left(roundVoteStart(t, r))}.`) }); });
  paintPlayer();
}
$('#bDetail').addEventListener('click', async e => {
  const v = e.target.closest('[data-tvote]'); if (!v || !tourId) return;
  if (!state.me) { signIn(); return; } if (!await ensureProfile()) return;
  const r = +v.dataset.round, m = +v.dataset.match, id = `${tourId}_${r}_${m}_${state.uid}`, cur = tVotes.find(x => x.id === id);
  try {
    if (cur && cur.entry === v.dataset.tvote) { await deleteDoc(doc(db, 'tvotes', id)); toast('Vote removed'); }
    else { await setDoc(doc(db, 'tvotes', id), { t: tourId, round: r, match: m, entry: v.dataset.tvote, by: state.uid, at: serverTimestamp() }); toast(cur ? 'Vote changed' : 'Vote counted'); }
  } catch (err) { console.error(err); toast(err?.code === 'permission-denied' ? 'Voting is closed for this round.' : 'Couldn’t vote'); }
});
$('#tNew').addEventListener('click', async () => {
  if (!state.me) { signIn(); return; } if (!await ensureProfile()) return;
  let starters = [], kits = []; try { starters = await starterKits(); } catch {}
  try { const s = await getDocs(query(collection(db, 'packs'), orderBy('at', 'desc'), limit(200))); kits = s.docs.map(d => ({ id: d.id, ...d.data() })); } catch {}
  const f = document.createElement('div'); f.className = 'pform';
  f.innerHTML = `<div><label for="toTitle">Tournament name</label><input id="toTitle" maxlength="80" placeholder="e.g. Winter chop bracket"></div>
    <div><label for="toDesc">Rules (optional)</label><textarea id="toDesc" maxlength="1000" rows="3" placeholder="e.g. Each round, flip something from the battle kit."></textarea></div>
    <div class="row2"><div><label for="toSize">Producers</label><select id="toSize"><option value="4">4 (2 rounds)</option><option value="8" selected>8 (3 rounds)</option><option value="16">16 (4 rounds)</option></select></div>
      <div><label for="toSign">Sign-ups close after</label><select id="toSign"><option value="1">1 day</option><option value="3" selected>3 days</option><option value="7">1 week</option><option value="14">2 weeks</option></select></div></div>
    <div class="row2"><div><label for="toRound">Each round: time to post</label><select id="toRound"><option value="1">1 day</option><option value="2">2 days</option><option value="3" selected>3 days</option><option value="7">1 week</option></select></div>
      <div><label for="toVote">Then time to vote</label><select id="toVote"><option value="1">1 day</option><option value="2" selected>2 days</option><option value="3">3 days</option></select></div></div>
    <div><label for="toKit">Tournament kit (optional)</label><select id="toKit"><option value="">None</option>${starters.length ? `<optgroup label="Chop Shop starter kits (royalty-free)">${starters.map(k => `<option value="${esc(k.id)}">${esc(k.name)} · ${esc(k.key)}</option>`).join('')}</optgroup>` : ''}${kits.length ? `<optgroup label="Library kits">${kits.map(k => `<option value="${esc(k.id)}">${esc(k.name)}</option>`).join('')}</optgroup>` : ''}</select></div>
    <p class="note" id="toPlan"></p><p class="note perr" role="alert"></p>`;
  const plan = () => { const rd = Math.log2(+f.querySelector('#toSize').value), days = +f.querySelector('#toSign').value + rd * (+f.querySelector('#toRound').value + +f.querySelector('#toVote').value); f.querySelector('#toPlan').textContent = `${rd} rounds, about ${days} days from today to the final result.`; };
  f.addEventListener('change', plan); plan();
  const err = f.querySelector('.perr');
  await modal({ title: 'Start a tournament', body: f, ok: 'Open sign-ups', setup: { validate: async () => {
    const title = f.querySelector('#toTitle').value.trim(); if (!title) { err.textContent = 'Name the tournament.'; return false; }
    const kitId = f.querySelector('#toKit').value, kit = kits.find(k => k.id === kitId) || starters.find(k => k.id === kitId), id = 'T' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    try {
      await setDoc(doc(db, 'tournaments', id), { title: title.slice(0, 80), desc: f.querySelector('#toDesc').value.trim().slice(0, 1000), kit: kitId, kitName: kit ? String(kit.name).slice(0, 80) : '', size: +f.querySelector('#toSize').value,
        signupEnd: Date.now() + (+f.querySelector('#toSign').value) * DAY, roundLen: (+f.querySelector('#toRound').value) * DAY, voteLen: (+f.querySelector('#toVote').value) * DAY, by: state.uid, byName: (state.me.displayName || '').slice(0, 60), at: serverTimestamp() });
      toast('Sign-ups are open'); tab = 'tours'; document.querySelectorAll('#bTabs [data-tab]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.tab === 'tours'))); location.hash = 't-' + id; return true;
    } catch (e) { console.error(e); err.textContent = 'Couldn’t create it (' + (e?.code || 'error') + '). If this keeps happening, republish firestore.rules.'; return false; }
  } } });
});

// ================= leaderboard =================
let board = null, boardLoading = false, season = seasonOf(Date.now());
async function loadBoard() {
  if (board || boardLoading || !fbOk) return; boardLoading = true;
  try {
    const [bv, te, tv] = await Promise.all([getDocs(query(collection(db, 'battlevotes'), limit(5000))), getDocs(query(collection(db, 'tentries'), limit(5000))), getDocs(query(collection(db, 'tvotes'), limit(5000)))]);
    const tData = {}; for (const t of tours) tData[t.id] = { signups: tSignups(t.id), entries: te.docs.map(d => d.data()).filter(e => e.t === t.id), votes: tv.docs.map(d => d.data()).filter(v => v.t === t.id) };
    board = { battles, bEntries: allEntries, bVotes: bv.docs.map(d => d.data()), tournaments: tours, tData };
  } catch (e) { console.error(e); board = { battles, bEntries: allEntries, bVotes: [], tournaments: [], tData: {} }; }
  boardLoading = false; if (tab === 'board') render();
}
function renderBoard() {
  if (!board) { $('#bList').innerHTML = '<div class="empty">Adding up the scores…</div>'; loadBoard(); return; }
  const now = Date.now(), cur = seasonOf(now), prevD = new Date(now); prevD.setUTCMonth(prevD.getUTCMonth() - 3); const prev = seasonOf(prevD.getTime());
  const rows = leaderboard(board, { season: season === 'all' ? null : season });
  $('#bList').innerHTML = `<div class="tboard"><div class="row" style="justify-content:space-between"><div class="seg" role="group" aria-label="Season">${[[cur, `This season (${cur})`], [prev, prev], ['all', 'All time']].map(([v, l]) => `<button type="button" data-season="${v}" aria-pressed="${season === v}">${l}</button>`).join('')}</div>
    <span class="note">Battle win ${POINTS.battleWin} · entry ${POINTS.battleEntry} · tournament match win ${POINTS.matchWin} · title ${POINTS.title}</span></div>
    ${rows.length ? `<div class="kbtable"><table><thead><tr><th>#</th><th>Producer</th><th>Points</th><th>Battle wins</th><th>Match wins</th><th>Titles</th><th>Entries</th></tr></thead><tbody>
      ${rows.slice(0, 50).map((p, i) => `<tr class="${p.uid === state.uid ? 'me' : ''}"><td>${i < 3 ? ['★', '2', '3'][i] : i + 1}</td><td><a href="profile.html?u=${encodeURIComponent(p.uid)}">${esc(handleOf(p.uid, p.name))}</a></td><td><b>${p.points}</b></td><td>${p.wins}</td><td>${p.matchWins}</td><td>${p.titles}</td><td>${p.entries}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty">No finished battles ${season === 'all' ? 'yet' : 'this season'}. Points arrive when battles and tournament rounds finish.</div>`}</div>`;
}
$('#bList').addEventListener('click', e => { const b = e.target.closest('[data-season]'); if (b) { season = b.dataset.season; render(); } });

onUser(render); onProfiles(render);
setInterval(render, 30000);   // deadlines tick over
route();
