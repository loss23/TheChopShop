// Crate digging: thumb through a 3D crate of records.
// Crates: Records (MusicBrainz + Cover Art Archive), Public-domain 78s (Internet Archive), Chop Shop kits, My crate (saved).
// Per record: tracklist, tempo/key (analysed from a Deezer preview or the archive audio), artist info, clearance info.
import { $, esc, toast, PADC, flash, ms } from './core.js?v=20261130l';
import { db, fbOk, state, onUser, signIn, collection, doc, getDoc, setDoc, deleteDoc, onSnapshot, query, where, orderBy, limit, serverTimestamp } from './fb.js?v=20261130l';
import { byline, ensureProfile, onProfiles } from './profiles.js?v=20261130l';
import { getChop, playBuf, ac } from './audio.js?v=20261130l';
import { matchDir, PD_RECORDING_YEAR, PD_WORK_YEAR } from './rights.js?v=20261130l';
import { analyze } from './analyze.js?v=20261130l';
import { putHandoff } from './handoff.js?v=20261130l';
import { youtubeApiKey } from '../crate-config.js?v=20261130l';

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
async function dig(){
  if(digging)return;digging=true;pulled=false;crateEl.classList.add('digging');$('#digBtn').disabled=true;
  panel.innerHTML='<div class="recempty"><span class="vt">DIGGING…</span><p class="note">Thumbing through the crate.</p></div>';
  // riffle placeholder sleeves until results land
  const ph=blanks(16);renderSleeves(ph);cur=0;layout();
  let run=true;const riffle=(async()=>{while(run){await sleep(reduce?400:85);if(!run)break;cur=(cur+1)%ph.length;if(cur===0){sl.classList.add('snap');layout();await sleep(30);sl.classList.remove('snap')}else layout()}})();
  let list=[],err='';
  try{list=await fetchCrate()}catch(e){console.error(e);err=String(e.message||e)}
  run=false;await riffle;
  if(!list.length){records=[];renderSleeves(blanks(6));cur=0;digging=false;layout();crateEl.classList.remove('digging');$('#digBtn').disabled=false;
    panel.innerHTML=`<div class="recempty"><span class="vt">EMPTY CRATE</span><p class="note">${err?'Couldn’t reach the record database right now — try again in a moment.':'Nothing matched those filters. Loosen them and dig again.'}</p></div>`;return}
  records=list;crateNo++;$('#crateNo').textContent=String(crateNo).padStart(2,'0');
  renderSleeves(records);
  // land: start with every sleeve tipped forward, then let them fall back one by one onto the first record
  if(!reduce){sl.classList.add('snap');cur=records.length-1;layout();void sl.offsetWidth;sl.classList.remove('snap');for(let i=records.length-2;i>=0;i--){cur=i;layout();await sleep(38)}}
  cur=0;digging=false;layout();crateEl.classList.remove('digging');$('#digBtn').disabled=false;
  sl.querySelector('.sleeve.front')?.classList.add('land');renderPanel();
}

async function fetchCrate(){
  const s=source;
  if(s==='records')return digRecords();
  if(s==='pd')return digPD();
  if(s==='kits')return digKits();
  if(s==='saved')return saved.filter(d=>!clearedOnly||d.src==='pd'||(d.src==='kit'&&['original','royalty-free','cleared'].includes(d.rights))).map(fromSaved);
  return [];
}

// MusicBrainz: random page of releases matching the filters (≤1 request per second, as MusicBrainz asks)
let lastMB=0;const mbCount=new Map();
async function mb(path){const w=lastMB+1100-Date.now();if(w>0)await sleep(w);lastMB=Date.now();const r=await fetch('https://musicbrainz.org/ws/2/'+path+(path.includes('?')?'&':'?')+'fmt=json');if(!r.ok)throw new Error('MusicBrainz '+r.status);return r.json()}
function mbQuery(){const p=['status:official'];const g=$('#fGenre').value,d=$('#fDecade').value,c=$('#fCountry').value,t=$('#fType').value,kw=$('#fKw').value.trim().replace(/["\\]/g,'');
  if(g)p.push(`tag:"${g}"`);p.push(d?`date:[${d} TO ${+d+9}]`:'date:[1950 TO 1999]');if(c)p.push(`country:${c}`);if(t)p.push(`primarytype:${t}`);if(kw)p.push(`(${kw})`);return p.join(' AND ')}
async function digRecords(){
  const query=mbQuery();let count=mbCount.get(query);
  if(count==null){const j=await mb(`release/?query=${q(query)}&limit=1`);count=j.count||0;mbCount.set(query,count)}
  if(!count)return [];
  const off=Math.floor(Math.random()*(Math.max(0,Math.min(count-24,3000))+1));
  const j=await mb(`release/?query=${q(query)}&limit=24&offset=${off}`);
  const seen=new Set();return shuffle((j.releases||[]).map(fromMB).filter(r=>{const k=(r.title+'|'+r.artist).toLowerCase();if(seen.has(k))return false;seen.add(k);return true}));
}
function fromMB(r){
  const artist=(r['artist-credit']||[]).map(a=>(a.name||a.artist?.name||'')+(a.joinphrase||'')).join('').trim();
  const artistId=(r['artist-credit']||[])[0]?.artist?.id||'';const rg=r['release-group']||{};
  const labels=(r['label-info']||[]).map(l=>({name:l.label?.name||'',id:l.label?.id||'',cat:l['catalog-number']||''})).filter(l=>l.name);
  return {src:'mb',key:'mb:'+r.id,id:r.id,title:r.title||'Untitled',artist,artistId,year:(r.date||'').slice(0,4),country:r.country||'',type:rg['primary-type']||'',labels,
    tags:(r.tags||[]).sort((a,b)=>(b.count||0)-(a.count||0)).map(t=>t.name).slice(0,6),cover:rg.id?`https://coverartarchive.org/release-group/${rg.id}/front-250`:`https://coverartarchive.org/release/${r.id}/front-250`};
}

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
  ['YouTube',`https://www.youtube.com/results?search_query=${q(s)}`],['Discogs',`https://www.discogs.com/search/?q=${q(s)}&type=all`],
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
function renderPanel(){
  const r=records[cur];if(!r){panel.innerHTML='';return}
  const cover=https(r.cover)?`<img src="${esc(r.cover)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">`:'';
  const head=`<div class="rechead"><div class="reccover" style="--art:${artBg(r.key)}">${cover}</div><div><span class="vt rsrc">${r.src==='pd'?'PUBLIC-DOMAIN 78':r.src==='kit'?'CHOP SHOP KIT':'RECORD'} · ${cur+1}/${records.length}</span><h2>${esc(r.title)}</h2>${r.artist?`<p class="recartist">${esc(r.artist)}</p>`:''}${r.src==='kit'?`<p class="recartist">${byline(r.kit.by,r.kit.byName)}</p>`:''}</div></div>`;
  const save=fbOk?`<button class="btn sm ${isSaved(r)?'':'alt'}" data-act="save" aria-pressed="${isSaved(r)}">${isSaved(r)?'★ In my crate':'☆ Save to my crate'}</button>`:'';
  let body='';
  if(r.src==='mb'){
    body=`${infoGrid(r)}
      ${r.tags&&r.tags.length?`<div class="row tags">${r.tags.map(t=>`<span class="pill">${esc(t)}</span>`).join('')}</div>`:''}
      <div class="row">${listenLinks(r)}</div>
      ${youtubeApiKey?`<div class="yt" id="yt"><button class="btn sm" data-act="yt">▶ Play the top YouTube result here</button></div>`:''}
      <div class="recsec"><h3>Tracks</h3><ol class="tracklist" id="tl"><li class="note">Loading tracklist…</li></ol><p class="note">Tap ▶ for a 30-second preview — tempo and key are worked out from it in your browser.</p></div>
      <div class="recsec"><h3>Artist</h3><div id="artistInfo"><p class="note">Loading…</p></div></div>
      <div class="recsec"><h3>Clearing a sample from this</h3>${pdBadge(r.year)}${ownerHint(r.labels)}<div id="writers"></div>
        <div class="row"><a class="btn sm" href="find.html?song=${q(r.title)}&artist=${q(r.artist)}">Find owners →</a><a class="btn alt sm" href="https://repertoire.bmi.com/" target="_blank" rel="noopener">Songview ↗</a><a class="btn alt sm" href="https://portal.themlc.com/search" target="_blank" rel="noopener">The MLC ↗</a></div></div>
      <div class="row recfoot">${save}<button class="btn alt sm" data-act="era">Dig this era & country</button></div>`;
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
  if(r.src==='mb'){loadTracks(r);loadArtist(r)}
  if(r.src==='pd')loadPD(r);
}

// ---- MusicBrainz details: tracklist, writers, artist ----
const mbCache=new Map();
async function mbOnce(path){if(!mbCache.has(path))mbCache.set(path,mb(path).catch(e=>{mbCache.delete(path);throw e}));return mbCache.get(path)}
async function loadTracks(r){
  const tl=$('#tl');if(!tl)return;
  try{const j=await mbOnce(`release/${r.id}?inc=recordings+work-rels+recording-level-rels+work-level-rels+artist-rels+labels`);if(records[cur]!==r)return;
    const tracks=(j.media||[]).flatMap(m=>m.tracks||[]).slice(0,30);
    tl.innerHTML=tracks.length?tracks.map((t,i)=>`<li data-t="${i}"><button class="tplay" data-act="prev" data-title="${esc(t.title)}" aria-label="Preview ${esc(t.title)}">▶</button><span class="tname">${esc(t.title)}</span><span class="tlen2">${fmtLen(t.length)}</span><span class="tan" data-an></span></li>`).join(''):'<li class="note">No tracklist on file.</li>';
    // songwriters / publishers from work relationships, when MusicBrainz has them
    const people=new Map();
    for(const t of tracks){for(const rel of t.recording?.relations||[]){if(rel.work){for(const wr of rel.work.relations||[]){if(['composer','lyricist','writer'].includes(wr.type)&&wr.artist)people.set(wr.artist.name,(people.get(wr.artist.name)||new Set()).add(wr.type));if(wr.type==='publishing'&&wr.label)people.set(wr.label.name+' (publisher)',new Set(['publisher']))}}}}
    const w=$('#writers');if(w)w.innerHTML=people.size?`<p class="note"><b>Credited writers${[...people.values()].some(s=>s.has('publisher'))?' & publishers':''}:</b> ${[...people.keys()].slice(0,10).map(esc).join(', ')}. Search their names in Songview or The MLC to find who administers the songs now.</p>`:'<p class="note">MusicBrainz has no songwriter credits for this release — look the songs up in Songview or The MLC.</p>';
  }catch(e){console.error(e);if(tl)tl.innerHTML='<li class="note">Couldn’t load the tracklist right now.</li>'}
}
async function loadArtist(r){
  const box=$('#artistInfo');if(!box)return;if(!r.artistId){box.innerHTML='<p class="note">No artist info.</p>';return}
  try{const a=await mbOnce(`artist/${r.artistId}?inc=url-rels+tags`);if(records[cur]!==r)return;
    const life=a['life-span']||{},area=a.area?.name||'',type=a.type||'';const tags=(a.tags||[]).sort((x,y)=>(y.count||0)-(x.count||0)).slice(0,6).map(t=>t.name);
    const urls=(a.relations||[]).map(x=>x.url?.resource).filter(Boolean);const wiki=urls.find(u=>/wikidata\.org/.test(u)),disc=urls.find(u=>/discogs\.com/.test(u));
    box.innerHTML=`<p><b>${esc(a.name)}</b>${a.disambiguation?` <span class="note">(${esc(a.disambiguation)})</span>`:''}<br><span class="note">${[type,area,life.begin?`active from ${esc(life.begin.slice(0,4))}${life.ended&&life.end?` to ${esc(life.end.slice(0,4))}`:''}`:''].filter(Boolean).map(esc).join(' · ')}</span></p>
      ${tags.length?`<div class="row tags">${tags.map(t=>`<span class="pill">${esc(t)}</span>`).join('')}</div>`:''}<div id="wikiSum"></div>
      <div class="row"><a class="btn alt sm" href="https://musicbrainz.org/artist/${q(a.id)}" target="_blank" rel="noopener">MusicBrainz ↗</a>${https(disc)?`<a class="btn alt sm" href="${esc(disc)}" target="_blank" rel="noopener">Discogs ↗</a>`:''}</div>`;
    if(wiki){const qid=wiki.split('/').pop();if(/^Q\d+$/.test(qid)){const wd=await fetch(`https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`).then(x=>x.json()).catch(()=>null);const title=wd?.entities?.[qid]?.sitelinks?.enwiki?.title;
      if(title){const s=await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${q(title)}`).then(x=>x.json()).catch(()=>null);const el=$('#wikiSum');if(el&&s&&s.extract&&records[cur]===r)el.innerHTML=`<p class="wiki">${esc(s.extract.slice(0,600))}${s.extract.length>600?'…':''} <a href="${esc(https(s.content_urls?.desktop?.page)||'https://en.wikipedia.org/wiki/'+q(title))}" target="_blank" rel="noopener">Wikipedia ↗</a></p>`}}}
  }catch(e){console.error(e);box.innerHTML='<p class="note">Couldn’t load artist info right now.</p>'}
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
  if(act==='era'){if(r.year)$('#fDecade').value=String(Math.floor(+r.year/10)*10);if(r.country&&[...$('#fCountry').options].some(o=>o.value===r.country))$('#fCountry').value=r.country;dig()}
  if(act==='yt'){const box=$('#yt');try{const j=await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1&q=${q(r.artist+' '+r.title)}&key=${q(youtubeApiKey)}`).then(x=>x.json());const id=j.items?.[0]?.id?.videoId;
    if(id&&/^[\w-]{6,20}$/.test(id))box.innerHTML=`<iframe class="ytframe" src="https://www.youtube-nocookie.com/embed/${id}" title="YouTube player" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;else box.innerHTML='<p class="note">No YouTube result (or the daily quota is used up).</p>'}catch{box.innerHTML='<p class="note">YouTube search failed.</p>'}}
  if(act==='analyze'||act==='chop'){const msg=$('#pdMsg');b.disabled=true;msg.textContent=act==='chop'?'Fetching the audio…':'Listening…';
    try{const blob=await fetchAudio(b.dataset.url);
      if(act==='chop'){await putHandoff(blob,`${r.title}.mp3`.replace(/[\\/:*?"<>|]+/g,' ').slice(0,80));location.href='library.html?from=crate';return}
      const res=await analyze(await ac().decodeAudioData(await blob.arrayBuffer()));ANALYSIS.set(r.key,res);
      const bb=$('.anbpm'),kk=$('.ankey');if(bb)bb.textContent=res.bpm?res.bpm+' BPM':'—';if(kk)kk.textContent=res.key||'—';msg.textContent='Worked out in your browser — treat as an estimate (old 78s often run off-speed).'}
    catch(x){console.error(x);msg.innerHTML='The archive didn’t let the page read this file directly. Use <b>Download MP3</b>, then drop it into the <a href="library.html">library</a>.'}
    b.disabled=false}
});
sl.addEventListener('click',e=>{const s=e.target.closest('.sleeve');if(!s||digging||!records.length)return;const i=+s.dataset.i;if(i===cur){pulled=!pulled;layout();if(pulled&&innerWidth<1000)panel.scrollIntoView({behavior:'smooth',block:'start'})}else go(i)});
$('#prevRec').addEventListener('click',()=>go(cur-1));$('#nextRec').addEventListener('click',()=>go(cur+1));
let wheelAcc=0,wheelT=0;crateEl.addEventListener('wheel',e=>{if(!records.length)return;e.preventDefault();const now=Date.now();if(now-wheelT>400)wheelAcc=0;wheelT=now;wheelAcc+=e.deltaY;if(Math.abs(wheelAcc)>=60){go(cur+Math.sign(wheelAcc));wheelAcc=0}},{passive:false});
let dragY=null;crateEl.addEventListener('pointerdown',e=>{dragY=e.clientY});addEventListener('pointerup',()=>dragY=null);
crateEl.addEventListener('pointermove',e=>{if(dragY==null)return;const d=e.clientY-dragY;if(Math.abs(d)>46){go(cur+(d>0?1:-1));dragY=e.clientY}});
crateEl.addEventListener('keydown',e=>{if(['ArrowDown','ArrowRight'].includes(e.key)){e.preventDefault();go(cur+1)}if(['ArrowUp','ArrowLeft'].includes(e.key)){e.preventDefault();go(cur-1)}if(e.key==='Enter'||e.key===' '){e.preventDefault();pulled=!pulled;layout()}});
$('#digBtn').addEventListener('click',dig);

// crates + filters
function setSource(s){source=s;document.querySelectorAll('[data-src]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.src===s)));
  document.querySelectorAll('[data-for]').forEach(el=>el.hidden=!el.dataset.for.split(' ').includes(s));
  $('#srcNote').innerHTML={records:'Random official releases from <a href="https://musicbrainz.org" target="_blank" rel="noopener">MusicBrainz</a>. Commercial records always need clearing before you release a sample.',
    pd:`Recordings from ${PD_RECORDING_YEAR} and earlier, digitised by the Internet Archive’s Great 78 Project. Public domain in the US.`,
    kits:'Kits shared by Chop Shop producers.',saved:'Records you saved while digging.'}[s];}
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
