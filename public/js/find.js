import { $, esc, copy, toast } from './core.js?v=20261201j';
import { DIR, matchDir } from './rights.js?v=20261201j';
import { byline, onProfiles } from './profiles.js?v=20261201j';
import { db, sub, collection, query, orderBy, limit } from './fb.js?v=20261201j';

const ST={'Cleared':'ok','Pre-cleared source':'ok','Clearance in progress':'warn','Not cleared — practice only':'red'};
let flips=[];
/* ---------- finder ---------- */
const HELP=[
 {n:'Songview',d:'ASCAP + BMI (with SESAC and GMR data) song ownership, splits and publisher contacts.',u:'https://repertoire.bmi.com/'},
 {n:'The MLC',d:'Who administers U.S. mechanical rights for a song.',u:'https://portal.themlc.com/search'},
 {n:'DMG Clearances',d:'Long-running sample clearance house for labels and artists.',u:'https://www.dmgclearances.com/'},
 {n:'Tracklib',d:'Marketplace of original records licensed for sampling.',u:'https://www.tracklib.com/'}];
const card=d=>`<div class="card"><span class="pill">${esc(d.t||'Resource')}</span><h3 style="margin-top:8px">${esc(d.n)}</h3>${d.d?`<p class="note">${esc(d.d)}</p>`:''}${d.x?`<p class="note">${esc(d.x)}</p>`:''}<a href="${d.u}">${esc(d.u.replace(/^https:\/\/(www\.)?/,'').replace(/\/$/,''))}</a></div>`;
$('#dirGrid').innerHTML=DIR.map(card).join('');$('#helpGrid').innerHTML=HELP.map(card).join('');
let lastQ='';
const lookups=q=>{const e=encodeURIComponent(q);return[
 ['Songview (ASCAP · BMI)','Writers, publisher shares and publisher contact info — paste your search','https://repertoire.bmi.com/'],
 ['ASCAP ACE repertory','Same data from ASCAP’s side','https://www.ascap.com/repertory'],
 ['The MLC public search','Which publisher administers the song in the U.S.','https://portal.themlc.com/search'],
 ['Discogs',`Label, ℗ and © lines for the exact pressing of “${q}”`,`https://www.discogs.com/search/?q=${e}&type=all`],
 ['MusicBrainz','Recording credits and release history',`https://musicbrainz.org/search?query=${e}&type=recording`],
 ['WhoSampled','Who else sampled it, and the credits they listed',`https://www.whosampled.com/search/?q=${e}`],
 ['U.S. Copyright Office records','Registrations and ownership transfers','https://publicrecords.copyright.gov/'],
 ['Web search','Publisher and label mentions',`https://duckduckgo.com/?q=${e}+publisher+record+label`]]};
$('#findForm').addEventListener('submit',ev=>{ev.preventDefault();
 const song=$('#fSong').value.trim(),art=$('#fArtist').value.trim(),own=$('#fOwner').value.trim();
 if(!song&&!art){toast('Enter a song or an artist');return}
 lastQ=[song,art].filter(Boolean).join(' ');
 $('#lookups').innerHTML=lookups(lastQ).map(([n,d,u])=>`<li><a href="${u}" target="_blank" rel="noopener"><b>${esc(n)}</b><span>${esc(d)}</span></a></li>`).join('');
 const m=own?matchDir(own):[];
 $('#contacts').innerHTML=m.length?`<div class="grid">${m.map(card).join('')}</div>`:`<div class="status">${own?`No directory match for “${esc(own)}”. `:''}Check the release credits on Discogs: the ℗ line names the master owner, the © line or publisher credit names the song's publisher. Then type them here, or look them up in Songview for direct contact info.</div>`;
 $('#mSrc').value=[song,art].filter(Boolean).join(' — ');buildMail();
 renderNotes();$('#findOut').hidden=false;$('#findOut').scrollIntoView({block:'start'});});
$('#copyQ').addEventListener('click',()=>copy(lastQ));
const buildMail=()=>{const v=id=>$(id).value.trim();
 $('#mailOut').textContent=`Subject: Sample clearance request — ${v('#mSrc')||'[song — artist]'}

Hello,

I'm ${v('#mYou')||'[name]'}, and I'd like to license a sample for my track "${v('#mTrack')||'[track title]'}".

Sampled work: ${v('#mSrc')||'[song — artist, release and year]'}
Portion used: ${v('#mTime')||'[timestamps]'}
How it's used: ${v('#mUse')}
Release plan: ${v('#mRel')}${v('#mDate')?`, targeting ${v('#mDate')}`:''}
Demo: ${v('#mDemo')||'[private link]'}

Could you confirm whether you control this ${'master recording / composition'} and what your terms would be? I'm happy to share anything else you need, and I'm requesting clearance from the other rights holders in parallel.

Thank you,
${v('#mYou')||'[name]'}`};
$('#mailForm').addEventListener('input',buildMail);buildMail();
$('#copyMail').addEventListener('click',()=>copy($('#mailOut').textContent));
// hand the request to the clearance tracker (it opens a pre-filled "New request")
$('#trackMail').addEventListener('click',()=>{
 const v=id=>$(id).value.trim();const song=v('#fSong'),artist=v('#fArtist');
 const pre={title:(v('#mSrc')||[song,artist].filter(Boolean).join(' — ')).slice(0,120),track:v('#mTrack').slice(0,80),email:$('#mailOut').textContent.slice(0,4000),master:v('#fOwner').slice(0,120)};
 try{sessionStorage.setItem('cs-new-clearance',JSON.stringify(pre))}catch{}
 location.href='tracker.html?new=1'});


// Prefill from ?song=&artist= (e.g. links from the Flips board).
{const p=new URLSearchParams(location.search);if(p.get('song')||p.get('artist')){$('#fSong').value=p.get('song')||'';$('#fArtist').value=p.get('artist')||'';$('#findForm').requestSubmit()}}
if(db)sub(query(collection(db,'flips'),orderBy('at','desc'),limit(500)),v=>{flips=v;renderNotes()},null,'flips');
/* ---------- community notes in finder ---------- */
function renderNotes(){const el=$('#commNotes');if(!el)return;const s=$('#fSong').value.toLowerCase().trim(),a=$('#fArtist').value.toLowerCase().trim();if(!s&&!a){el.innerHTML='';return}
 const hit=t=>{t=String(t||'').toLowerCase();return(s&&t.includes(s))||(a&&t.includes(a))};
 const fl=flips.filter(f=>hit(f.sample)&&f.rights).slice(0,5);
 el.innerHTML=fl.length?fl.map(f=>`<div class="status" style="margin-bottom:8px"><span class="pill ${ST[f.status]||''}">${esc(f.status)}</span> <b>${esc(f.sample)}</b><br>${esc(f.rights)}<div class="notefrom">${byline(f.by,f.byName)}</div></div>`).join(''):`<p class="note">No one has shared rights notes for this sample yet. If you clear it, post your flip with notes so the next producer knows who to call.</p>`}

onProfiles(renderNotes);
