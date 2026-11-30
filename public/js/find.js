import { $, esc, copy, toast } from './core.js?v=20261130c';
import { byline, onProfiles } from './profiles.js?v=20261130c';
import { db, sub, collection, query, orderBy, limit } from './fb.js?v=20261130c';

const ST={'Cleared':'ok','Pre-cleared source':'ok','Clearance in progress':'warn','Not cleared — practice only':'red'};
let flips=[];
/* ---------- finder ---------- */
const DIR=[
 {n:'Universal Music Publishing Group',t:'Publisher',a:['umpg','universal music publishing','universal publishing','polygram','rondor'],u:'https://www.umusicpub.com/',x:'Each territory office has a "How to License Music" page. Its U.S. (Nashville) page lists umpg.licensing@umusic.com.'},
 {n:'Sony Music Publishing',t:'Publisher',a:['sony music publishing','sony/atv','sony atv','emi','emi april','emi blackwood','jobete','famous music'],u:'https://www.sonymusicpub.com/',x:'Owns the former EMI Music Publishing catalog, including Jobete (Motown songs).'},
 {n:'Warner Chappell Music',t:'Publisher',a:['warner chappell','warner/chappell','chappell','warner-tamerlane','warner tamerlane','wb music'],u:'https://www.warnerchappell.com/',x:''},
 {n:'Kobalt Music',t:'Publisher',a:['kobalt'],u:'https://www.kobaltmusic.com/',x:''},
 {n:'BMG Rights Management',t:'Publisher & label',a:['bmg','chrysalis'],u:'https://www.bmg.com/',x:''},
 {n:'Concord',t:'Publisher & label',a:['concord','fantasy','stax','prestige','riverside','imagem','boosey'],u:'https://concord.com/',x:'Stax: later-era masters sit with Concord; pre-1968 Stax masters went to Atlantic (Warner). Check the release year.'},
 {n:'Reservoir Media',t:'Publisher & label',a:['reservoir','tommy boy'],u:'https://www.reservoir-media.com/',x:''},
 {n:'Primary Wave',t:'Publisher',a:['primary wave'],u:'https://www.primarywave.com/',x:''},
 {n:'Universal Music Group',t:'Masters',a:['umg','universal','motown','def jam','island','capitol','interscope','geffen','verve','blue note','chess','mca','polydor','mercury','a&m','decca','impulse'],u:'https://www.universalmusic.com/',x:'Master licensing runs through the local UMG company in the country of release.'},
 {n:'Sony Music Entertainment',t:'Masters',a:['sony music','columbia','rca','epic','legacy','arista','jive','okeh'],u:'https://www.sonymusic.com/',x:"Sony Music's European licensing page has a recording-rights request form, and reminds you publishing is cleared separately."},
 {n:'Warner Music Group',t:'Masters',a:['wmg','warner','atlantic','elektra','asylum','rhino','reprise','warner bros','atco','sire','nonesuch','parlophone'],u:'https://www.wmg.com/',x:''}];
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
const matchDir=s=>{s=s.toLowerCase().trim();if(s.length<3)return[];return DIR.filter(d=>d.a.some(a=>s.includes(a)||(a.length>=4&&a.includes(s)))||d.n.toLowerCase().includes(s))};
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


// Prefill from ?song=&artist= (e.g. links from the Flips board).
{const p=new URLSearchParams(location.search);if(p.get('song')||p.get('artist')){$('#fSong').value=p.get('song')||'';$('#fArtist').value=p.get('artist')||'';$('#findForm').requestSubmit()}}
if(db)sub(query(collection(db,'flips'),orderBy('at','desc'),limit(500)),v=>{flips=v;renderNotes()},null,'flips');
/* ---------- community notes in finder ---------- */
function renderNotes(){const el=$('#commNotes');if(!el)return;const s=$('#fSong').value.toLowerCase().trim(),a=$('#fArtist').value.toLowerCase().trim();if(!s&&!a){el.innerHTML='';return}
 const hit=t=>{t=String(t||'').toLowerCase();return(s&&t.includes(s))||(a&&t.includes(a))};
 const fl=flips.filter(f=>hit(f.sample)&&f.rights).slice(0,5);
 el.innerHTML=fl.length?fl.map(f=>`<div class="status" style="margin-bottom:8px"><span class="pill ${ST[f.status]||''}">${esc(f.status)}</span> <b>${esc(f.sample)}</b><br>${esc(f.rights)}<div class="notefrom">${byline(f.by,f.byName)}</div></div>`).join(''):`<p class="note">No one has shared rights notes for this sample yet. If you clear it, post your flip with notes so the next producer knows who to call.</p>`}

onProfiles(renderNotes);
