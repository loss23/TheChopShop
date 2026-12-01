// Crate digging: thumb through a 3D crate of records.
import { mountYT, ytId } from './ytpads.js?v=20261201k';
import { markStep } from './progress.js?v=20261201k';
// Crates: Records (Discogs), Public-domain 78s (Internet Archive), Chop Shop kits, My crate (saved).
// Per record: tracklist, tempo/key (analysed from a Deezer preview or the archive audio), artist info, clearance info.
import { $, esc, toast, PADC, flash, ms } from './core.js?v=20261201k';
import { db, fbOk, state, onUser, signIn, collection, doc, getDoc, setDoc, deleteDoc, onSnapshot, query, where, orderBy, limit, serverTimestamp } from './fb.js?v=20261201k';
import { byline, ensureProfile, onProfiles } from './profiles.js?v=20261201k';
import { getChop, playBuf, ac } from './audio.js?v=20261201k';
import { matchDir, PD_RECORDING_YEAR, PD_WORK_YEAR } from './rights.js?v=20261201k';
import { analyze } from './analyze.js?v=20261201k';
import { putHandoff } from './handoff.js?v=20261201k';
import { youtubeApiKey, discogsToken } from '../crate-config.js?v=20261201k';

const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep=t=>new Promise(r=>setTimeout(r,t));
const hash=s=>{let h=2166136261;for(const c of String(s))h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0};
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const fmtLen=msec=>{if(!msec)return '';const s=Math.round(msec/1000);return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`};
const q=s=>encodeURIComponent(s);
const https=u=>/^https:\/\//.test(String(u||''))?String(u):'';

let source='records',clearedOnly=false,records=[],cur=0,pulled=false,digging=false,crateNo=1,packs=[],saved=[],packsReady=false;
const sl=$('#sleeves'),crateEl=$('#crate'),panel=$('#rec');

// ---------- sleeve art ----------
const SLV=[['#e2581b','#f4ecdc'],['#2a1a10','#e9a92a'],['#7e3412','#fbf6ec'],['#e9a92a','#2a1a10'],['#5a7a26','#f4ecdc'],['#c24a18','#fbf6ec'],['#21140b','#e2581b'],['#d9c3a0','#7e3412']];
function artBg(seed){const h=hash(seed),[a,b]=SLV[h%SLV.length],p=(h>>4)%4;
  return p===0?`radial-gradient(circle at 50% 56%,${b} 0 20%,${a} 20.5% 29%,${b} 29.5% 33%,${a} 33.5%)`
    :p===1?`repeating-linear-gradient(${(h%4)*45}deg,${a} 0 16px,${b} 16px 32px)`
    :p===2?`linear-gradient(${a} 0 58%,${b} 58% 64%,${a} 64% 70%,${b} 70% 76%,${a} 76%)`
    :`linear-gradient(135deg,${a} 50%,${b} 50%)`}
function sleeveHTML(r,i){
  const cls=r.src==='pd'?'r78':r.src==='kit'?'kitslv':'';
  const img=https(r.cover)?`<img src="${esc(r.cover)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`:'';
  const kit=r.src==='kit'?`<div class="minipads">${Array.from({length:16},(_,k)=>`<i style="background:${k<(r.kit.chops||[]).length?PADC[k%8]:'#3a2717'}"></i>`).join('')}</div>`:'';
  return `<div class="sleeve ${cls}" data-i="${i}" style="--art:${artBg(r.key)}"><div class="art">${img}${kit}<span class="sltitle"><b>${esc(r.title)}</b>${r.artist?`<em>${esc(r.artist)}</em>`:''}</span></div></div>`;
}
const blanks=n=>Array.from({length:n},(_,i)=>({key:'blank'+i+Math.random(),title:'',artist:'',src:'blank'}));

// ---------- 3D layout ----------
function layout(){
  const els=sl.children,n=els.length,mob=innerWidth<700;
  for(let i=0;i<n;i++){const el=els[i],o=i-cur;let t,op=1,br=1;
    if(o<0){const k=Math.min(-o,5);t=`translate3d(0,${20+k*5}px,${110+k*3}px) rotateX(-80deg)`;op=-o>5?0:1}
    else if(o===0){t=pulled?`translate3d(0,${mob?-60:-96}px,90px) rotateX(-2deg) scale(1.03)`:`translate3d(0,-30px,40px) rotateX(-5deg)`}
    else{const k=Math.min(o,14);t=`translate3d(0,${-k*6}px,${-k*24}px) rotateX(-13deg)`;op=o>14?0:1;br=1-Math.min(o,10)*.055}
    el.style.transform=t;el.style.opacity=op;el.style.pointerEvents=(o<0||op===0)?'none':'';el.style.zIndex=String(o<0?600+i:500-o);el.style.filter=br<1?`brightness(${br})`:'';el.classList.toggle('front',o===0);el.classList.toggle('pulled',o===0&&pulled);
  }
  $('#recCount').textContent=records.length?`${cur+1} / ${records.length}`:'0 / 0';
  $('#prevRec').disabled=cur<=0||digging;$('#nextRec').disabled=cur>=records.length-1||digging;
}
function renderSleeves(list){sl.innerHTML=list.map(sleeveHTML).join('');sl.querySelectorAll('img').forEach(im=>im.addEventListener('error',()=>im.remove(),{once:true}))}
const go=i=>{if(digging||!records.length)return;const n=Math.max(0,Math.min(records.length-1,i));if(n===cur)return;cur=n;pulled=false;layout();renderPanel()};

// ---------- digging (with the riffle animation while loading) ----------
let redig=false;
async function dig(){
  if(digging){redig=true;return}redig=false;digging=true;pulled=false;crateEl.classList.add('digging');$('#digBtn').disabled=true;
  panel.innerHTML='<div class="recempty"><span class="vt">DIGGING…</span><p class="note">Thumbing through the crate.</p></div>';
  // riffle placeholder sleeves until results land
  const ph=blanks(16);renderSleeves(ph);cur=0;layout();
  let run=true;const riffle=(async()=>{while(run){await sleep(reduce?400:85);if(!run)break;cur=(cur+1)%ph.length;if(cur===0){sl.classList.add('snap');layout();await sleep(30);sl.classList.remove('snap')}else layout()}})();
  let list=[],err='';
  try{list=await fetchCrate()}catch(e){console.error(e);err=String(e.message||e)}
  run=false;await riffle;
  if(!list.length){records=[];renderSleeves(blanks(6));cur=0;digging=false;layout();crateEl.classList.remove('digging');$('#digBtn').disabled=false;
    panel.innerHTML=`<div class="recempty"><span class="vt">EMPTY CRATE</span><p class="note">${err?'Couldn’t reach the record database right now — try again in a moment.':'Nothing matched those filters. Loosen them and dig again.'}</p></div>`;if(redig)dig();return}
  records=list;crateNo++;$('#crateNo').textContent=String(crateNo).padStart(2,'0');
  renderSleeves(records);
  // land: start with every sleeve tipped forward, then let them fall back one by one onto the first record
  if(!reduce){sl.classList.add('snap');cur=records.length-1;layout();void sl.offsetWidth;sl.classList.remove('snap');for(let i=records.length-2;i>=0;i--){cur=i;layout();await sleep(38)}}
  cur=0;digging=false;layout();crateEl.classList.remove('digging');$('#digBtn').disabled=false;
  sl.querySelector('.sleeve.front')?.classList.add('land');renderPanel();
  if(redig)dig();
}

async function fetchCrate(){
  const s=source;
  if(s==='records')return digRecords();
  if(s==='pd')return digPD();
  if(s==='kits')return digKits();
  if(s==='saved')return saved.filter(d=>!clearedOnly||d.src==='pd'||(d.src==='kit'&&['original','royalty-free','cleared'].includes(d.rights))).map(fromSaved);
  return [];
}

// Discogs: the record database. Searching with filters needs a free personal token (Discogs requires
// a signed-in user for search); without one, "lucky dig" pulls random release IDs instead.
const DG='https://api.discogs.com';
const GENRES={soul:{genre:'Funk / Soul',style:'Soul'},funk:{genre:'Funk / Soul',style:'Funk'},jazz:{genre:'Jazz'},'jazz-funk':{style:'Jazz-Funk'},'spiritual jazz':{genre:'Jazz',style:'Spiritual Jazz'},
  gospel:{style:'Gospel'},blues:{genre:'Blues'},disco:{style:'Disco'},boogie:{style:'Boogie'},psychedelic:{style:'Psychedelic Rock'},'bossa nova':{style:'Bossa Nova'},samba:{style:'Samba'},
  afrobeat:{style:'Afrobeat'},highlife:{style:'Highlife'},reggae:{genre:'Reggae'},dub:{style:'Dub'},'library music':{style:'Library'},soundtrack:{style:'Soundtrack'},'city pop':{style:'City Pop'},
  'italo-disco':{style:'Italo-Disco'},exotica:{style:'Exotica'},krautrock:{style:'Krautrock'},folk:{genre:'Folk, World, & Country'},latin:{genre:'Latin'},salsa:{style:'Salsa'},'hip hop':{genre:'Hip Hop'},electro:{style:'Electro'}};
const COUNTRIES={US:'US',GB:'UK',JP:'Japan',BR:'Brazil',FR:'France',DE:'Germany',IT:'Italy',NG:'Nigeria',GH:'Ghana',JM:'Jamaica',ZA:'South Africa',ET:'Ethiopia',TR:'Turkey',IN:'India',MX:'Mexico',CA:'Canada',NL:'Netherlands',SE:'Sweden',KR:'South Korea'};
const FORMATS={album:'Album',single:'Single',ep:'EP',vinyl:'Vinyl','7in':'7"'};
const TOKEN_RE=/^[A-Za-z0-9]{20,60}$/;
export const dgToken=()=>{let t='';try{t=localStorage.getItem('discogsToken')||''}catch{}return TOKEN_RE.test(t)?t:(TOKEN_RE.test(discogsToken||'')?discogsToken:'')};
let dgQueue=Promise.resolve(),lastDG=0;
// one request at a time, spaced to stay inside Discogs' limits (60/min with a token, 25/min without)
function dg(path,params={}){
  const run=async()=>{const t=dgToken(),w=lastDG+(t?1050:2500)-Date.now();if(w>0)await sleep(w);lastDG=Date.now();
    const u=new URL(DG+path);for(const [k,v] of Object.entries(params))if(v!==''&&v!=null)u.searchParams.set(k,String(v));if(t)u.searchParams.set('token',t);
    const r=await fetch(u);if(!r.ok){const e=new Error('Discogs '+r.status);e.status=r.status;throw e}return r.json()};
  const p=dgQueue.then(run,run);dgQueue=p.catch(()=>{});return p;
}
const dgCount=new Map();
function dgFilters(){const g=GENRES[$('#fGenre').value]||{},d=$('#fDecade').value,c=COUNTRIES[$('#fCountry').value]||'',f=FORMATS[$('#fType').value]||'',kw=$('#fKw').value.trim().slice(0,60);
  const lo=d?+d:1955,hi=d?+d+9:1995;return {type:'release',genre:g.genre||'',style:g.style||'',country:c,format:f,q:kw,year:lo+Math.floor(Math.random()*(hi-lo+1))}}
async function dgSearch(p){
  const k=JSON.stringify(p);let pages=dgCount.get(k);
  if(pages==null){const j=await dg('/database/search',{...p,per_page:50,page:1});pages=j.pagination?.pages||0;dgCount.set(k,pages);if(pages<=1)return j.results||[]}
  if(!pages)return [];const j=await dg('/database/search',{...p,per_page:50,page:1+Math.floor(Math.random()*Math.min(pages,200))});return j.results||[];
}
async function digRecords(){
  if(!dgToken())return luckyDig();
  let p=dgFilters(),res=await dgSearch(p);
  if(!res.length&&p.style){p={...p,q:[p.q,p.style].filter(Boolean).join(' '),style:''};res=await dgSearch(p)}          // unknown style: search it as a keyword
  if(!res.length&&!$('#fDecade').value){p={...p,year:''};res=await dgSearch(p)}                                           // no hits that year: any year
  const seen=new Set();return shuffle(res.filter(r=>{const k=r.master_id?'m'+r.master_id:'r'+r.id;if(seen.has(k))return false;seen.add(k);return true}).map(fromDGSearch)).slice(0,24);
}
// no token: random release IDs (filters can't apply)
async function luckyDig(){
  const ids=Array.from({length:8},()=>1+Math.floor(Math.random()*32000000));
  const got=await Promise.all(ids.map(id=>fetch(`${DG}/releases/${id}`).then(r=>r.ok?r.json():null).catch(()=>null)));
  return got.filter(Boolean).map(fromDGRelease);
}
const splitTitle=t=>{const i=String(t||'').indexOf(' - ');return i>0?[t.slice(0,i),t.slice(i+3)]:['',String(t||'Untitled')]};
const goodImg=u=>https(u)&&!/spacer\.gif/.test(u)?u:'';
const cleanName=s=>String(s||'').replace(/\s\(\d+\)$/,'').replace(/\*$/,'');   // "Name (2)" / "Name*" → "Name"
function fromDGSearch(r){const [artist,title]=splitTitle(r.title);
  return {src:'dg',key:'dg:'+r.id,id:String(r.id),title,artist:cleanName(artist),year:String(r.year||'').slice(0,4),country:r.country||'',type:(r.format||[]).slice(0,3).join(', '),
    labels:[...new Set(r.label||[])].slice(0,3).map(n=>({name:cleanName(n),cat:''})),tags:[...(r.style||[]),...(r.genre||[])].slice(0,6),cover:goodImg(r.cover_image||r.thumb),want:r.community?.want||0,have:r.community?.have||0}}
function fromDGRelease(d){const r={src:'dg',key:'dg:'+d.id,id:String(d.id),title:d.title||'Untitled',artist:cleanName((d.artists||[]).map(a=>cleanName(a.anv||a.name)+(a.join?` ${a.join} `:'')).join('').replace(/\s+/g,' ').trim()||d.artists_sort),
  artistId:String((d.artists||[])[0]?.id||''),year:String(d.year||d.released||'').slice(0,4),country:d.country||'',type:(d.formats||[]).map(f=>[f.name,...(f.descriptions||[])].join(' ')).slice(0,2).join(', '),
  labels:(d.labels||[]).slice(0,3).map(l=>({name:cleanName(l.name),cat:l.catno||''})),tags:[...(d.styles||[]),...(d.genres||[])].slice(0,6),cover:goodImg((d.images||[])[0]?.uri150||d.thumb),
  want:d.community?.want||0,have:d.community?.have||0};dgCache.set(r.id,Promise.resolve(d));return r}
const dgCache=new Map();
function dgRelease(id){if(!dgCache.has(id))dgCache.set(id,dg(`/releases/${id}`).catch(e=>{dgCache.delete(id);throw e}));return dgCache.get(id)}

// Internet Archive: Great 78 Project, recordings old enough to be public domain in the US
const iaCount=new Map();
async function ia(params){const base=['https://archive.org/advancedsearch.php','https://cors.archive.org/advancedsearch.php'];let last;for(const b of base){try{const r=await fetch(`${b}?${params}&output=json`);if(r.ok)return r.json()}catch(e){last=e}}throw last||new Error('Internet Archive unreachable')}
async function digPD(){
  const kw=$('#fKw').value.trim().replace(/[^\w\s'-]/g,'');const lo=+$('#fFrom').value||1900;
  const query=`collection:(georgeblood) AND mediatype:(audio) AND year:[${lo} TO ${PD_RECORDING_YEAR}]${kw?` AND (${kw})`:''}`;
  let n=iaCount.get(query);if(n==null){const j=await ia(`q=${q(query)}&fl[]=identifier&rows=0`);n=j.response?.numFound||0;iaCount.set(query,n)}
  if(!n)return [];const page=1+Math.floor(Math.random()*Math.max(1,Math.min(Math.floor(n/24),400)));
  const j=await ia(`q=${q(query)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&fl[]=subject&rows=24&page=${page}`);
  return shuffle((j.response?.docs||[]).map(d=>({src:'pd',key:'ia:'+d.identifier,ia:d.identifier,title:String(d.title||'Untitled').slice(0,120),artist:[].concat(d.creator||[]).join(', ').slice(0,120),year:String(d.year||'').slice(0,4),
    tags:[].concat(d.subject||[]).slice(0,5).map(String),cover:`https://archive.org/services/img/${encodeURIComponent(d.identifier)}`})));
}

// Chop Shop kits
async function digKits(){
  if(!packsReady){for(let i=0;i<40&&!packsReady;i++)await sleep(100)}
  return shuffle(packs.filter(p=>!clearedOnly||['original','royalty-free','cleared'].includes(p.rights)).slice()).slice(0,24).map(p=>({src:'kit',key:'kit:'+p.id,kit:p,title:p.name,artist:'',year:'',rights:p.rights,cover:''}));
}
function fromSaved(d){const r={...d.rec,src:d.src,key:d.key,savedId:d.id};if(d.src==='kit'){const p=packs.find(x=>x.id===d.rec.kitId);r.kit=p||{id:d.rec.kitId,name:d.rec.title,chops:[]}}return r}

// ---------- record panel ----------
const ANALYSIS=new Map();   // key -> {bpm,key,confidence,from}
function pdBadge(year){const y=+year;if(!y)return '';
  return y<=PD_RECORDING_YEAR?`<div class="clear ok"><b>Public domain in the US</b><span>Recordings published in ${PD_RECORDING_YEAR} or earlier are free to sample in the US${y<=PD_WORK_YEAR?' — and the song itself is old enough to be public domain too':''}. Other countries have different terms.</span></div>`
   :`<div class="clear warn"><b>Needs clearance</b><span>Released ${y}: you need a license for the master recording (label) <i>and</i> the composition (publishers) before you release anything that samples it.</span></div>`}
function ownerHint(labels){
  const hits=[];for(const l of labels||[]){const m=matchDir(l.name);if(m.length)hits.push({label:l.name,owner:m.find(x=>/Masters|label/i.test(x.t))||m[0]})}
  if(!hits.length)return labels&&labels.length?`<p class="note">We don’t have a parent company on file for ${esc(labels[0].name)}. Check Discogs for the ℗ line — catalogs get sold, so the current owner may differ.</p>`:'';
  const h=hits[0];return `<p class="note">Likely current owner of <b>${esc(h.label)}</b>’s catalog: <a href="${esc(h.owner.u)}" target="_blank" rel="noopener">${esc(h.owner.n)}</a>. ${h.owner.x?esc(h.owner.x)+' ':''}Always confirm with the ℗ line on the exact release.</p>`;
}
function listenLinks(r){const s=`${r.artist} ${r.title}`;return [
  ['YouTube',`https://www.youtube.com/results?search_query=${q(s)}`],
  ['WhoSampled',`https://www.whosampled.com/search/?q=${q(s)}`],['Spotify',`https://open.spotify.com/search/${q(s)}`]].map(([n,u])=>`<a class="btn alt sm" href="${u}" target="_blank" rel="noopener">${n} ↗</a>`).join('')}
const isSaved=r=>saved.some(d=>d.key===r.key);
const metaRow=(k,v)=>v?`<div><dt>${k}</dt><dd>${v}</dd></div>`:'';
function infoGrid(r,a){
  const an=a||ANALYSIS.get(r.key);
  return `<dl class="recinfo">
    ${metaRow('Year',esc(r.year||'—'))}${metaRow('Country',esc(r.country||''))}${metaRow('Format',esc(r.type||(r.src==='pd'?'78 rpm':r.src==='kit'?'Kit':'')))}
    <div><dt>Tempo</dt><dd class="anbpm">${an&&an.bpm?`${an.bpm} BPM`:'<span class="note">—</span>'}</dd></div>
    <div><dt>Key</dt><dd class="ankey">${an&&an.key?`${esc(an.key)}${an.confidence<.35?' <span class="note">(rough)</span>':''}`:'<span class="note">—</span>'}</dd></div>
    ${r.labels&&r.labels.length?metaRow('Label',r.labels.map(l=>esc(l.name)+(l.cat&&l.cat!=='[none]'?` <span class="note">${esc(l.cat)}</span>`:'')).join('<br>')):''}
  </dl>`;
}
function renderPanel(){if(records[cur])markStep('dig');
  const r=records[cur];if(!r){panel.innerHTML='';return}
  const cover=https(r.cover)?`<img src="${esc(r.cover)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">`:'';
  const head=`<div class="rechead"><div class="reccover" style="--art:${artBg(r.key)}">${cover}</div><div><span class="vt rsrc">${r.src==='pd'?'PUBLIC-DOMAIN 78':r.src==='kit'?'CHOP SHOP KIT':'RECORD'} · ${cur+1}/${records.length}</span><h2>${esc(r.title)}</h2>${r.artist?`<p class="recartist">${esc(r.artist)}</p>`:''}${r.src==='kit'?`<p class="recartist">${byline(r.kit.by,r.kit.byName)}</p>`:''}</div></div>`;
  const save=fbOk?`<button class="btn sm ${isSaved(r)?'':'alt'}" data-act="save" aria-pressed="${isSaved(r)}">${isSaved(r)?'★ In my crate':'☆ Save to my crate'}</button>`:'';
  let body='';
  if(r.src==='dg'){
    body=`${infoGrid(r)}
      ${r.tags&&r.tags.length?`<div class="row tags">${r.tags.map(t=>`<span class="pill">${esc(t)}</span>`).join('')}</div>`:''}
      <div class="row">${listenLinks(r)}</div>
      <div class="recsec ytsec"><h3>Chop it on YouTube</h3><div id="vids"><p class="note">Looking for this record’s videos on Discogs…</p></div>
        <form class="ytpaste" data-ytpaste><input name="yt" placeholder="…or paste any YouTube link" aria-label="YouTube link" inputmode="url" autocomplete="off"><button class="btn alt sm" type="submit">Load</button><a class="btn ghost sm" href="https://www.youtube.com/results?search_query=${q(r.artist+' '+r.title)}" target="_blank" rel="noopener">Search YouTube ↗</a></form>
        <div id="vidBox"></div></div>
      <div class="recsec"><h3>Tracks</h3><ol class="tracklist" id="tl"><li class="note">Loading from Discogs…</li></ol><p class="note">Tap ▶ for a 30-second preview — tempo and key are worked out from it in your browser.</p></div>
      <div class="recsec"><h3>Artist</h3><div id="artistInfo"><p class="note">Loading…</p></div></div>
      <div class="recsec"><h3>Clearing a sample from this</h3>${pdBadge(r.year)}${ownerHint(r.labels)}<div id="credits"><p class="note">Loading credits…</p></div>
        <div class="row"><a class="btn sm" href="find.html?song=${q(r.title)}&artist=${q(r.artist)}">Find owners →</a><a class="btn alt sm" href="https://repertoire.bmi.com/" target="_blank" rel="noopener">Songview ↗</a><a class="btn alt sm" href="https://portal.themlc.com/search" target="_blank" rel="noopener">The MLC ↗</a></div></div>
      <div class="row recfoot" id="sale"></div>
      <div class="row recfoot">${save}<a class="btn alt sm" href="https://www.discogs.com/release/${q(r.id)}" target="_blank" rel="noopener">Discogs page ↗</a><button class="btn alt sm" data-act="era">Dig this era & country</button></div>`;
  }else if(r.src==='mb'){
    // saved before the switch to Discogs
    body=`${infoGrid(r)}<div class="row">${listenLinks(r)}</div>
      <div class="recsec"><h3>Clearing a sample from this</h3>${pdBadge(r.year)}${ownerHint(r.labels)}<div class="row"><a class="btn sm" href="find.html?song=${q(r.title)}&artist=${q(r.artist)}">Find owners →</a></div></div>
      <div class="row recfoot">${save}<a class="btn alt sm" href="https://musicbrainz.org/release/${q(r.id)}" target="_blank" rel="noopener">MusicBrainz ↗</a></div>`;
  }else if(r.src==='pd'){
    body=`${infoGrid(r)}
      ${r.tags&&r.tags.length?`<div class="row tags">${r.tags.map(t=>`<span class="pill">${esc(t)}</span>`).join('')}</div>`:''}
      <div class="recsec" id="pdPlayer"><p class="note">Loading audio…</p></div>
      <div class="recsec"><h3>Clearing a sample from this</h3>${pdBadge(r.year)}<p class="note">Digitised by the Internet Archive’s Great 78 Project. Check the label scan for the exact release year before you rely on it.</p></div>
      <div class="row recfoot">${save}<a class="btn alt sm" href="https://archive.org/details/${q(r.ia)}" target="_blank" rel="noopener">Archive page ↗</a></div>`;
  }else if(r.src==='kit'){
    const k=r.kit,RL={original:'Original',cleared:'Cleared','royalty-free':'Royalty-free'};
    body=`${infoGrid({...r,year:'',type:'Kit'},{bpm:+k.bpm||null,key:k.key||null,confidence:1})}
      <div class="pads recpads">${(k.chops||[]).slice(0,16).map((c,i)=>`<button class="pad" data-c="${esc(c.id)}" style="background:${PADC[i%8]}" aria-label="Play chop ${i+1}">${i+1}</button>`).join('')||'<p class="note">This kit was removed.</p>'}</div>
      <div class="recsec"><h3>Clearing</h3><div class="clear ${['original','royalty-free','cleared'].includes(k.rights)?'ok':'warn'}"><b>${esc(RL[k.rights]||'Unlabeled')}</b><span>${k.rights==='original'?'The uploader made these sounds.':k.rights==='cleared'?'The uploader says they hold a license to share these.':k.rights==='royalty-free'?'From a royalty-free or pre-cleared source — check that source’s terms.':'Rights not stated.'}</span></div></div>
      <div class="row recfoot">${save}<a class="btn sm" href="beats.html?kit=${q(k.id)}">Make a beat →</a><a class="btn alt sm" href="library.html">Library</a></div>`;
  }
  panel.innerHTML=head+body;
  if(r.src==='dg'){loadDetails(r);loadArtist(r)}
  if(r.src==='pd')loadPD(r);
}

// ---- Discogs details: tracklist, credits, ℗/© and publishers, videos, artist ----
const dgMarkup=s=>String(s||'').replace(/\[(?:a|l|m|r)=([^\]]+)\]/g,'$1').replace(/\[(?:a|l|m|r)\d+\]/g,'').replace(/\[url=[^\]]*\]([^\[]*)\[\/url\]/g,'$1').replace(/\[\/?[biu]\]/g,'');
const WRITER=/written|compos|lyrics|words by|music by|songwriter|arranged/i;
const COMPANY_ROLES=['Phonographic Copyright (p)','Copyright (c)','Published By','Licensed From','Licensed To','Record Company','Marketed By','Distributed By'];
async function loadDetails(r){
  const tl=$('#tl');if(!tl)return;
  let d;try{d=await dgRelease(r.id)}catch(e){console.error(e);if(records[cur]===r){tl.innerHTML=`<li class="note">${e.status===429?'Discogs is busy — wait a few seconds and reopen this record.':'Couldn’t load this record from Discogs right now.'}</li>`;const c=$('#credits');if(c)c.innerHTML=''}return}
  if(records[cur]!==r)return;
  if(!r.artistId&&d.artists?.[0]?.id){r.artistId=String(d.artists[0].id);loadArtist(r)}
  if(!r.labels?.some(l=>l.cat))r.labels=(d.labels||[]).slice(0,3).map(l=>({name:cleanName(l.name),cat:l.catno||''}));
  const tracks=(d.tracklist||[]).filter(t=>t.type_!=='heading').slice(0,30);
  tl.innerHTML=tracks.length?tracks.map((t,i)=>`<li data-t="${i}"><button class="tplay" data-act="prev" data-title="${esc(t.title)}" aria-label="Preview ${esc(t.title)}">▶</button><span class="tname">${t.position?`<span class="note">${esc(t.position)}</span> `:''}${esc(t.title)}</span><span class="tlen2">${esc(t.duration||'')}</span><span class="tan" data-an></span></li>`).join(''):'<li class="note">No tracklist on file.</li>';
  // videos (YouTube links that Discogs users attached to the release)
  const vids=(d.videos||[]).map(v=>({...v,yt:(String(v.uri||'').match(/(?:v=|youtu\.be\/|embed\/)([\w-]{6,20})/)||[])[1]})).filter(v=>v.yt).slice(0,6);
  const vb=$('#vids');if(vb)vb.innerHTML=vids.length?`<p class="note" style="margin:0 0 8px">Pick a video to load it into the cue pads:</p><div class="row">${vids.map((v,i)=>`<button class="btn alt sm" data-act="vid" data-yt="${esc(v.yt)}" aria-pressed="false">▶ ${esc(String(v.title||'Video '+(i+1)).slice(0,48))}</button>`).join('')}</div>`:'<p class="note" style="margin:0">Discogs has no videos for this release. Search YouTube, then paste the link below.</p>';
  // credits for clearing: ℗ / © lines, publishers, writers
  const comp=(d.companies||[]).filter(c=>COMPANY_ROLES.includes(c.entity_type_name));
  const writers=new Map();for(const a of [...(d.extraartists||[]),...tracks.flatMap(t=>t.extraartists||[])])if(WRITER.test(a.role||''))writers.set(cleanName(a.anv||a.name),a.role);
  const owners=[];for(const c of comp){const m=matchDir(c.name);if(m.length)owners.push({c,m:m[0]})}
  const cr=$('#credits');if(!cr)return;
  cr.innerHTML=`${comp.length?`<dl class="credits">${COMPANY_ROLES.filter(role=>comp.some(c=>c.entity_type_name===role)).map(role=>`<div><dt>${esc(role.replace(' (p)',' ℗').replace(' (c)',' ©'))}</dt><dd>${comp.filter(c=>c.entity_type_name===role).map(c=>esc(cleanName(c.name))).join('<br>')}</dd></div>`).join('')}</dl>`:'<p class="note">Discogs has no ℗, © or publisher credits on this release — check the label and sleeve scans.</p>'}
    ${owners.length?`<p class="note">Likely current owner: <a href="${esc(owners[0].m.u)}" target="_blank" rel="noopener">${esc(owners[0].m.n)}</a> (via ${esc(cleanName(owners[0].c.name))}). ${owners[0].m.x?esc(owners[0].m.x)+' ':''}Catalogs get sold — confirm before you send a request.</p>`:''}
    ${writers.size?`<p class="note"><b>Credited writers:</b> ${[...writers.keys()].slice(0,10).map(esc).join(', ')}. Search them in Songview or The MLC to find who administers the songs now.</p>`:''}`;
  const sale=$('#sale');if(sale)sale.innerHTML=[d.num_for_sale?`<a class="btn alt sm" href="https://www.discogs.com/sell/release/${q(r.id)}" target="_blank" rel="noopener">Buy the record · ${d.num_for_sale} for sale${d.lowest_price?` from $${Math.round(d.lowest_price)}`:''} ↗</a>`:'',
    d.community?`<span class="note">${d.community.have||0} have · ${d.community.want||0} want</span>`:''].join('');
}
async function loadArtist(r){
  const box=$('#artistInfo');if(!box)return;if(!r.artistId||r.artistId==='194'){box.innerHTML='<p class="note">No artist info (various artists).</p>';return}
  try{const a=await dg(`/artists/${r.artistId}`);if(records[cur]!==r)return;
    const urls=(a.urls||[]).filter(u=>https(u)),wiki=urls.find(u=>/wikipedia\.org\/wiki\//.test(u));const prof=dgMarkup(a.profile).trim();
    box.innerHTML=`<p><b>${esc(cleanName(a.name))}</b>${a.realname&&a.realname!==a.name?` <span class="note">(${esc(a.realname)})</span>`:''}</p>
      ${a.members?.length?`<p class="note">Members: ${a.members.slice(0,8).map(m=>esc(cleanName(m.name))).join(', ')}</p>`:''}
      <div id="wikiSum">${prof?`<p class="wiki">${esc(prof.slice(0,600))}${prof.length>600?'…':''}</p>`:''}</div>
      <div class="row"><a class="btn alt sm" href="${esc(https(a.uri)||'https://www.discogs.com/artist/'+q(r.artistId))}" target="_blank" rel="noopener">Discogs ↗</a>${urls.filter(u=>u!==wiki).slice(0,2).map(u=>`<a class="btn alt sm" href="${esc(u)}" target="_blank" rel="noopener">${esc(new URL(u).hostname.replace(/^www\./,''))} ↗</a>`).join('')}</div>`;
    if(wiki&&!prof){const title=decodeURIComponent(wiki.split('/wiki/')[1]||'');const s=await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${q(title)}`).then(x=>x.json()).catch(()=>null);const el=$('#wikiSum');
      if(el&&s&&s.extract&&records[cur]===r)el.innerHTML=`<p class="wiki">${esc(s.extract.slice(0,600))}${s.extract.length>600?'…':''} <a href="${esc(https(s.content_urls?.desktop?.page)||wiki)}" target="_blank" rel="noopener">Wikipedia ↗</a></p>`}
  }catch(e){console.error(e);if(records[cur]===r)box.innerHTML='<p class="note">Couldn’t load artist info right now.</p>'}
}

// ---- Deezer previews (JSONP: Deezer's API has no CORS) + analysis ----
let jn=0;function jsonp(url){return new Promise((res,rej)=>{const cb='__dz'+(++jn)+'_'+Date.now();const s=document.createElement('script');const t=setTimeout(()=>{done();rej(new Error('timeout'))},9000);
  function done(){delete window[cb];s.remove();clearTimeout(t)}window[cb]=d=>{done();res(d)};s.src=`${url}${url.includes('?')?'&':'?'}output=jsonp&callback=${cb}`;s.onerror=()=>{done();rej(new Error('jsonp'))};document.head.appendChild(s)})}
let audioEl=null;
async function preview(r,title,li){
  const an=li.querySelector('[data-an]'),btn=li.querySelector('.tplay');
  if(audioEl&&audioEl.dataset.k===r.key+title&&!audioEl.paused){audioEl.pause();btn.textContent='▶';return}
  an.textContent='finding…';
  try{const d=await jsonp(`https://api.deezer.com/search?q=${q(`artist:"${r.artist.split(/,|&| feat/i)[0].trim()}" track:"${title}"`)}&limit=1`);const t=d?.data?.[0];
    if(!t||!https(t.preview)){an.textContent='no preview';return}
    if(audioEl)audioEl.pause();document.querySelectorAll('.tplay').forEach(b=>b.textContent='▶');
    audioEl=new Audio(t.preview);audioEl.dataset.k=r.key+title;audioEl.play().catch(()=>{});btn.textContent='❚❚';audioEl.onended=()=>{btn.textContent='▶'};
    an.textContent='analysing…';
    let res=null;try{const buf=await fetch(t.preview).then(x=>{if(!x.ok)throw 0;return x.arrayBuffer()});res=await analyze(await ac().decodeAudioData(buf))}catch{}
    if(!res||!res.bpm){const tr=await jsonp(`https://api.deezer.com/track/${t.id}`).catch(()=>null);res={...(res||{}),bpm:res?.bpm||(tr&&tr.bpm>0?Math.round(tr.bpm):null)}}
    an.innerHTML=[res.bpm?`${res.bpm} BPM`:'',res.key?esc(res.key):''].filter(Boolean).join(' · ')||'<span class="note">no reading</span>';
    if(!ANALYSIS.has(r.key)&&(res.bpm||res.key)){ANALYSIS.set(r.key,res);const b=$('.anbpm'),k=$('.ankey');if(b&&res.bpm)b.textContent=res.bpm+' BPM';if(k&&res.key)k.textContent=res.key}
  }catch(e){console.error(e);an.textContent='preview unavailable'}
}
// ---- Internet Archive audio for 78s ----
async function loadPD(r){
  const box=$('#pdPlayer');if(!box)return;
  let file=null;try{const m=await fetch(`https://archive.org/metadata/${q(r.ia)}`).then(x=>x.json());file=(m.files||[]).find(f=>/\.mp3$/i.test(f.name)&&/VBR|MP3/i.test(f.format||''))||(m.files||[]).find(f=>/\.mp3$/i.test(f.name))}catch{}
  if(records[cur]!==r)return;
  if(!file){box.innerHTML=`<iframe class="iaframe" src="https://archive.org/embed/${q(r.ia)}" title="Play ${esc(r.title)}" allow="autoplay"></iframe>`;return}
  const url=`https://archive.org/download/${q(r.ia)}/${file.name.split('/').map(q).join('/')}`;
  box.innerHTML=`<audio controls preload="none" src="${esc(url)}"></audio><div class="row"><button class="btn sm" data-act="analyze" data-url="${esc(url)}">Find tempo & key</button><button class="btn hot sm" data-act="chop" data-url="${esc(url)}">Chop it →</button><a class="btn alt sm" href="${esc(url)}" target="_blank" rel="noopener">Download MP3 ↗</a></div><p class="note" id="pdMsg"></p>`;
}
async function fetchAudio(url){const r=await fetch(url);if(!r.ok)throw new Error(r.status);return r.blob()}

// ---------- saving to "My crate" ----------
async function toggleSave(r){
  if(!state.me){toast('Sign in to save records');signIn();return}if(!await ensureProfile())return;
  const id=`${state.uid}_${r.key.replace(/\//g,'_')}`.slice(0,700),ref=doc(db,'digs',id);
  try{if(isSaved(r)){await deleteDoc(ref);toast('Removed from your crate')}
    else{const rec={title:String(r.title).slice(0,120),artist:String(r.artist||'').slice(0,120),year:String(r.year||'').slice(0,4),country:String(r.country||'').slice(0,4),cover:https(r.cover).slice(0,300),
      id:String(r.id||'').slice(0,64),ia:String(r.ia||'').slice(0,120),artistId:String(r.artistId||'').slice(0,64),kitId:r.kit?String(r.kit.id).slice(0,64):'',labels:(r.labels||[]).slice(0,3).map(l=>({name:String(l.name).slice(0,80),cat:String(l.cat||'').slice(0,40)})),type:String(r.type||'').slice(0,20)};
      await setDoc(ref,{uid:state.uid,key:r.key.slice(0,200),src:r.src,rights:String(r.rights||'').slice(0,20),rec,at:serverTimestamp()});toast('Saved to your crate')}}
  catch(e){console.error(e);toast('Couldn’t save ('+(e?.code||'error')+')')}
}

// ---------- events ----------
panel.addEventListener('click',async e=>{
  const b=e.target.closest('[data-act]'),r=records[cur];
  const pad=e.target.closest('[data-c]');if(pad){flash(pad);try{const c=await getChop(pad.dataset.c);playBuf(c.buf)}catch{toast('That chop couldn’t load')}return}
  if(!b||!r)return;const act=b.dataset.act;
  if(act==='save')toggleSave(r);
  if(act==='prev')preview(r,b.dataset.title,b.closest('li'));
  if(act==='era'){if(r.year&&[...$('#fDecade').options].some(o=>o.value===String(Math.floor(+r.year/10)*10)))$('#fDecade').value=String(Math.floor(+r.year/10)*10);const cc=Object.keys(COUNTRIES).find(k=>COUNTRIES[k]===r.country);if(cc)$('#fCountry').value=cc;dig()}
  if(act==='vid'){document.querySelectorAll('[data-act=vid]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));mountYT($('#vidBox'),b.dataset.yt,{title:r.title,artist:r.artist});$('#vidBox').scrollIntoView({behavior:'smooth',block:'nearest'})}
  if(act==='yt'){const box=$('#yt');try{const j=await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1&q=${q(r.artist+' '+r.title)}&key=${q(youtubeApiKey)}`).then(x=>x.json());const id=j.items?.[0]?.id?.videoId;
    if(id&&/^[\w-]{11}$/.test(id))mountYT(box,id,{title:r.title,artist:r.artist});else box.innerHTML='<p class="note">No YouTube result (or the daily quota is used up).</p>'}catch{box.innerHTML='<p class="note">YouTube search failed.</p>'}}
  if(act==='analyze'||act==='chop'){const msg=$('#pdMsg');b.disabled=true;msg.textContent=act==='chop'?'Fetching the audio…':'Listening…';
    try{const blob=await fetchAudio(b.dataset.url);
      if(act==='chop'){await putHandoff(blob,`${r.title}.mp3`.replace(/[\\/:*?"<>|]+/g,' ').slice(0,80));location.href='library.html?from=crate';return}
      const res=await analyze(await ac().decodeAudioData(await blob.arrayBuffer()));ANALYSIS.set(r.key,res);
      const bb=$('.anbpm'),kk=$('.ankey');if(bb)bb.textContent=res.bpm?res.bpm+' BPM':'—';if(kk)kk.textContent=res.key||'—';msg.textContent='Worked out in your browser — treat as an estimate (old 78s often run off-speed).'}
    catch(x){console.error(x);msg.innerHTML='The archive didn’t let the page read this file directly. Use <b>Download MP3</b>, then drop it into the <a href="library.html">library</a>.'}
    b.disabled=false}
});
panel.addEventListener('submit',e=>{const f=e.target.closest('[data-ytpaste]');if(!f)return;e.preventDefault();const r=records[cur],id=ytId(f.elements.yt.value);
  if(!id){toast('That doesn’t look like a YouTube link');return}document.querySelectorAll('[data-act=vid]').forEach(x=>x.setAttribute('aria-pressed','false'));mountYT($('#vidBox'),id,{title:r?.title||'',artist:r?.artist||''});f.reset()});
sl.addEventListener('click',e=>{const s=e.target.closest('.sleeve');if(!s||digging||!records.length)return;const i=+s.dataset.i;if(i===cur){pulled=!pulled;layout();if(pulled&&innerWidth<1000)panel.scrollIntoView({behavior:'smooth',block:'start'})}else go(i)});
$('#prevRec').addEventListener('click',()=>go(cur-1));$('#nextRec').addEventListener('click',()=>go(cur+1));
let wheelAcc=0,wheelT=0;crateEl.addEventListener('wheel',e=>{if(!records.length)return;e.preventDefault();const now=Date.now();if(now-wheelT>400)wheelAcc=0;wheelT=now;wheelAcc+=e.deltaY;if(Math.abs(wheelAcc)>=60){go(cur+Math.sign(wheelAcc));wheelAcc=0}},{passive:false});
let dragY=null;crateEl.addEventListener('pointerdown',e=>{dragY=e.clientY});addEventListener('pointerup',()=>dragY=null);
crateEl.addEventListener('pointermove',e=>{if(dragY==null)return;const d=e.clientY-dragY;if(Math.abs(d)>46){go(cur+(d>0?1:-1));dragY=e.clientY}});
crateEl.addEventListener('keydown',e=>{if(['ArrowDown','ArrowRight'].includes(e.key)){e.preventDefault();go(cur+1)}if(['ArrowUp','ArrowLeft'].includes(e.key)){e.preventDefault();go(cur-1)}if(e.key==='Enter'||e.key===' '){e.preventDefault();pulled=!pulled;layout()}});
$('#digBtn').addEventListener('click',dig);

// crates + filters
function srcNote(s){return {records:dgToken()?'Random releases from <a href="https://www.discogs.com" target="_blank" rel="noopener">Discogs</a>, the world’s biggest record database. Commercial records always need clearing before you release a sample.'
      :'<b>Lucky dig:</b> totally random records from <a href="https://www.discogs.com" target="_blank" rel="noopener">Discogs</a>. Add a free Discogs token under the filters to dig by genre, decade and region.',
    pd:`Recordings from ${PD_RECORDING_YEAR} and earlier, digitised by the Internet Archive’s Great 78 Project. Public domain in the US.`,
    kits:'Kits shared by Chop Shop producers.',saved:'Records you saved while digging.'}[s]}
function setSource(s){source=s;document.querySelectorAll('[data-src]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.src===s)));
  document.querySelectorAll('[data-for]').forEach(el=>el.hidden=!el.dataset.for.split(' ').includes(s));
  const lucky=s==='records'&&!dgToken();document.querySelectorAll('.dgfilter').forEach(el=>el.classList.toggle('off',lucky));
  $('#srcNote').innerHTML=srcNote(s)}
// Discogs token (kept in this browser only)
function showToken(){const t=dgToken(),saved=(()=>{try{return !!localStorage.getItem('discogsToken')}catch{return false}})();
  $('#dgState').textContent=t?(saved?'Token saved in this browser.':'Using the site’s token.'):'No token — lucky dig only.';$('#dgClear').hidden=!saved}
$('#dgSave').addEventListener('click',async()=>{const v=$('#dgTok').value.trim();if(!TOKEN_RE.test(v)){toast('That doesn’t look like a Discogs token');return}
  const b=$('#dgSave');b.disabled=true;try{const r=await fetch(`${DG}/oauth/identity?token=${q(v)}`);if(r.status===401){toast('Discogs rejected that token');return}
    try{localStorage.setItem('discogsToken',v)}catch{}$('#dgTok').value='';dgCount.clear();showToken();setSource(source);toast('Discogs token saved');if(source==='records')dig()}
  catch{toast('Couldn’t reach Discogs to check the token')}finally{b.disabled=false}});
$('#dgClear').addEventListener('click',()=>{try{localStorage.removeItem('discogsToken')}catch{}dgCount.clear();showToken();setSource(source);toast('Token removed')});
showToken();
document.querySelectorAll('[data-src]').forEach(b=>b.addEventListener('click',()=>{if(b.disabled)return;setSource(b.dataset.src);dig()}));
$('#fCleared').addEventListener('change',e=>{clearedOnly=e.target.checked;const rb=$('[data-src="records"]');rb.disabled=clearedOnly;rb.title=clearedOnly?'Commercial records always need clearing, so they’re hidden while “Cleared samples only” is on':'';
  $('#clearedNote').hidden=!clearedOnly;if(clearedOnly&&source==='records')setSource('pd');dig()});
$('#fTo').textContent=PD_RECORDING_YEAR;
['fGenre','fDecade','fCountry','fType','fFrom'].forEach(id=>$('#'+id)?.addEventListener('change',dig));
$('#fKw').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();dig()}});

// data
onProfiles(()=>{if(records[cur]?.src==='kit')renderPanel()});
if(fbOk){
  onSnapshot(query(collection(db,'packs'),orderBy('at','desc'),limit(500)),s=>{packs=s.docs.map(d=>({id:d.id,...d.data()}));packsReady=true},()=>{packsReady=true});
  let unsub=null;onUser(s=>{if(unsub){unsub();unsub=null}saved=[];if(s.uid)unsub=onSnapshot(query(collection(db,'digs'),where('uid','==',s.uid)),x=>{saved=x.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>ms(b.at)-ms(a.at));if(records[cur])renderPanel()},e=>console.error(e))});
}else{packsReady=true;document.querySelectorAll('[data-src="saved"],[data-src="kits"]').forEach(b=>b.hidden=true)}
const params=new URLSearchParams(location.search);if(params.get('crate')&&['records','pd','kits','saved'].includes(params.get('crate')))setSource(params.get('crate'));else setSource('records');
renderSleeves(blanks(10));layout();dig();
