// Beat market: producers sell beats outright — one buyer, full rights, sale final — with a 30-second preview.
// Buyers pay on the seller's own checkout page (Stripe, PayPal, Gumroad, BeatStars…). The Chop Shop never handles money.
import { $, esc, toast, ms, confirmDialog, flash } from './core.js?v=20261201m';
import { featureBtn } from './featured.js?v=20261201m';
import { embedBtn } from './embedcode.js?v=20261201m';
import { db, fbOk, state, onUser, signIn, sub, collection, doc, setDoc, getDoc, deleteDoc, updateDoc, query, orderBy, limit, serverTimestamp, increment, getDocs, where } from './fb.js?v=20261201m';
import { saveBtn } from './social.js?v=20261201m';
import { byline, ensureProfile, onProfiles, profiles } from './profiles.js?v=20261201m';
import { linksHTML } from './socials.js?v=20261201m';
import { ac, floatToPCM, toB64, fromB64 } from './audio.js?v=20261201m';
import { commentBtn, threadHTML, onComments } from './comments.js?v=20261201m';
import { reportBtn } from './report.js?v=20261201m';
import { deleteListing } from './content.js?v=20261201m';
import { analyze } from './analyze.js?v=20261201m';

export const PAY_RE=/^https:\/\/(buy\.stripe\.com|checkout\.stripe\.com|(www\.)?paypal\.com|paypal\.me|([a-z0-9-]+\.)?gumroad\.com|(www\.)?beatstars\.com|(www\.)?airbit\.com|payhip\.com|ko-fi\.com|(www\.)?buymeacoffee\.com|[a-z0-9-]+\.lemonsqueezy\.com|([a-z0-9-]+\.)?bandcamp\.com)(\/[^\s]*)?$/i;
const PSR=22050,PMAX=30,PART=200000;
const GENRES=['Boom bap','Lo-fi','Trap','Drill','R&B','Soul','Jazz','Gospel','House','Afrobeats','Reggaeton','Pop','Ambient','Experimental','Other'];
const RL={original:['Sample-free / original','ok'],cleared:['Samples cleared','ok'],'royalty-free':['Royalty-free samples','warn']};
const money=n=>'$'+(Math.round(n*100)/100).toLocaleString(undefined,{minimumFractionDigits:n%1?2:0,maximumFractionDigits:2});
const hash=s=>{let h=2166136261;for(const c of String(s))h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0};
const COV=[['#e2581b','#2a1a10'],['#2a1a10','#e9a92a'],['#7e3412','#fbf6ec'],['#e9a92a','#2a1a10'],['#5a7a26','#fbf6ec'],['#21140b','#e2581b']];
const cover=id=>{const h=hash(id),[a,b]=COV[h%COV.length],p=(h>>5)%3;return p===0?`linear-gradient(${a} 0 55%,${b} 55% 61%,${a} 61% 67%,${b} 67% 73%,${a} 73%)`:p===1?`radial-gradient(circle at 30% 70%,${b} 0 26%,${a} 26.5%)`:`repeating-linear-gradient(-45deg,${a} 0 18px,${b} 18px 36px)`};

let stats={},listings=[],filterMine=false,seller=new URLSearchParams(location.search).get('seller')||'',focusId=new URLSearchParams(location.search).get('l')||'';
const open=new Set(focusId?[focusId]:[]);

// ---------- preview playback (one at a time, with a player bar) ----------
const cache=new Map();let player=null;
async function loadPreview(l){if(cache.has(l.id))return cache.get(l.id);
  const parts=await Promise.all(Array.from({length:Math.min(6,+l.parts||1)},(_,i)=>getDoc(doc(db,'listingaudio',`${l.id}-${i}`))));
  const arrs=parts.filter(s=>s.exists()).map(s=>fromB64(s.data().b64));const n=arrs.reduce((a,x)=>a+x.length,0);if(!n)throw new Error('no audio');
  const pcm=new Int16Array(n);let o=0;for(const a of arrs){pcm.set(a,o);o+=a.length}
  const buf=ac().createBuffer(1,n,PSR),d=buf.getChannelData(0);for(let i=0;i<n;i++)d[i]=pcm[i]/32768;cache.set(l.id,buf);return buf}
function stop(){if(player){try{player.src.stop()}catch{}player=null}cancelAnimationFrame(raf);$('#pbar').hidden=true;document.querySelectorAll('.lplay[aria-pressed=true]').forEach(b=>{b.setAttribute('aria-pressed','false');b.textContent='▶'})}
let raf=0;const tick=()=>{if(!player)return;const c=ac(),t=c.currentTime-player.t0,p=Math.min(1,t/player.dur);$('#pbarFill').style.width=(p*100)+'%';$('#pbarTime').textContent=`0:${String(Math.floor(t)).padStart(2,'0')} / 0:${String(Math.round(player.dur)).padStart(2,'0')}`;raf=requestAnimationFrame(tick)};
async function play(l,btn){
  if(player&&player.id===l.id){stop();return}stop();btn.textContent='…';
  try{const buf=await loadPreview(l),c=ac();c.resume&&c.resume();const s=c.createBufferSource();s.buffer=buf;s.connect(c.destination);s.start();player={id:l.id,src:s,t0:c.currentTime,dur:buf.duration};s.onended=()=>{if(player&&player.src===s)stop()};
    btn.textContent='❚❚';btn.setAttribute('aria-pressed','true');$('#pbarTitle').textContent=l.title;$('#pbarBy').innerHTML=byline(l.by,l.byName);$('#pbar').hidden=false;tick()}
  catch(e){console.error(e);btn.textContent='▶';toast('That preview couldn’t load')}
}
$('#pbarStop').addEventListener('click',stop);

// ---------- browsing ----------
// older listings stored tiers; use the first one
const priceOf=l=>+(l.price??l.licenses?.[0]?.price)||0;
const urlOf=l=>{const u=l.url??l.licenses?.[0]?.url??'';return PAY_RE.test(u)?u:''};
let kindF='beat',sellKind='beat',myKits=[];
const kindOf=l=>l.kind==='pack'?'pack':'beat';
document.querySelectorAll('#mKind [data-kind]').forEach(b=>b.addEventListener('click',()=>{kindF=b.dataset.kind;document.querySelectorAll('#mKind [data-kind]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));render()}));
function render(){
  const qv=$('#mQ').value.toLowerCase().trim(),g=$('#mGenre').value,mx=+$('#mMax').value||0,so=$('#mSort').value,showSold=$('#mSold').checked;
  let list=listings.filter(l=>(!kindF||kindOf(l)===kindF)&&(showSold||l.status!=='sold')&&(!g||l.genre===g)&&(!mx||priceOf(l)<=mx)&&(!filterMine||l.by===state.uid)&&(!seller||l.by===seller)
    &&(!qv||[l.title,l.genre,l.key,(l.tags||[]).join(' '),l.byName,l.desc].join(' ').toLowerCase().includes(qv)));
  if(so==='low')list.sort((a,b)=>priceOf(a)-priceOf(b));else if(so==='high')list.sort((a,b)=>priceOf(b)-priceOf(a));
  $('#mSeller').hidden=!seller;if(seller)$('#mSellerName').innerHTML=byline(seller)+linksHTML(profiles.get(seller)?.links,{compact:true});
  $('#mCount').textContent=`${list.length} ${kindF==='pack'?`pack${list.length===1?'':'s'}`:kindF==='beat'?`beat${list.length===1?'':'s'}`:`listing${list.length===1?'':'s'}`}`;
  $('#listings').innerHTML=list.length?list.map(card).join(''):`<div class="empty">${listings.length?(kindF==='pack'&&!listings.some(l=>kindOf(l)==='pack')?'No sample packs yet. List the first one below.':'Nothing matches those filters.'):'Nothing for sale yet. List the first beat or pack below.'}</div>`;
  if(focusId){const el=document.getElementById('L-'+focusId);if(el){el.scrollIntoView({block:'center'});focusId=''}}
}
function card(l){
  const pk=kindOf(l)==='pack',mine=state.uid&&l.by===state.uid,canDel=mine||state.admin,sold=l.status==='sold',rl=RL[l.rights]||['Rights not stated',''],isOpen=open.has(l.id),u=urlOf(l);
  return `<article class="listing ${sold?'sold':''}" id="L-${esc(l.id)}">
    <div class="lcover" style="--cov:${cover(l.id)}"><button class="lplay" data-play="${esc(l.id)}" aria-pressed="false" aria-label="Play preview of ${esc(l.title)}">▶</button>${sold?`<span class="stamp">${pk?'CLOSED':'SOLD'}</span>`:''}${pk?'<span class="packtag">SAMPLE PACK</span>':''}<span class="lbpm vt">${l.bpm?esc(l.bpm)+' BPM':''}${l.key?' · '+esc(l.key):''}</span></div>
    <div class="lbody">
      <div class="ltop"><h3>${esc(l.title)}</h3><span class="lprice">${sold?(pk?'Closed':'Sold'):money(priceOf(l))}</span></div>
      <div class="note">${byline(l.by,l.byName)}${l.genre?' · '+esc(l.genre):''}</div>
      <div class="row ltags">${pk?`<span class="pill ok">Royalty-free use</span>${l.count?`<span class="pill">${esc(l.count)} sounds</span>`:''}${l.format?`<span class="pill">${esc(l.format)}</span>`:''}`:'<span class="pill ok">Full rights · 1 buyer</span>'}<span class="pill ${rl[1]}">${rl[0]}</span>${(l.tags||[]).slice(0,3).map(t=>`<span class="pill">#${esc(t)}</span>`).join('')}</div>
      ${isOpen?`<div class="licenses">${l.desc?`<p class="ldesc">${esc(l.desc)}</p>`:''}${l.includes?`<p class="ldesc"><b>Included:</b> ${esc(l.includes)}</p>`:''}
        ${l.kitRef?`<p class="ldesc"><b>Free demo kit:</b> <a href="beats.html?kit=${encodeURIComponent(l.kitRef)}">try some of these sounds in the beat maker</a>.</p>`:''}
        <p class="note paynote">${pk?'<b>Sold to any number of buyers, with royalty-free use of the sounds in your own music.</b> You can’t resell or share the sounds themselves. All sales are final.':'<b>Full, exclusive rights to one buyer. All sales are final.</b> Once it’s bought, the beat comes off the market.'} You pay on the seller’s own checkout page${u?` (${esc(hostOf(u))})`:''} and the seller delivers the files. The Chop Shop doesn’t process payments.</p></div>`:''}
      <div class="lact"><span class="row">${embedBtn('listing',l.id,l.title)}${featureBtn('listing',l.id,l.title,l.by,l.byName)}${!sold&&u?`<a class="btn hot sm" href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow" data-buy="${esc(l.id)}">${pk?'Buy pack':'Buy'} · ${money(priceOf(l))} ↗</a>`:''}<button class="btn sm alt" data-open="${esc(l.id)}" aria-expanded="${isOpen}">${isOpen?'Hide details':'Details'}</button>${commentBtn('listing',l.id)}${saveBtn('listing',l.id,l.title,pk?'Sample pack':'Beat for sale')}${!mine&&!sold&&fbOk?`<a class="btn alt sm" href="inbox.html?to=${encodeURIComponent(l.by)}&listing=${encodeURIComponent(l.id)}&title=${encodeURIComponent(l.title)}">Message seller</a>`:''}</span>
        <span class="row">${mine?`<span class="note lstats" title="Only you see this">${(stats[l.id]?.views||0)} views · ${(stats[l.id]?.clicks||0)} buy clicks</span>`:''}${mine&&!sold?`<button class="btn alt sm" data-sold="${esc(l.id)}">${pk?'Close listing':'Mark sold'}</button>`:''}${reportBtn('listing',l.id,l.by,l.title)}${canDel?`<button class="btn sm ghost danger" data-del="${esc(l.id)}">Delete</button>`:''}</span></div>
      ${threadHTML('listing',l.id,l.by)}
    </div></article>`;
}
const hostOf=u=>{try{return new URL(u).hostname.replace(/^www\./,'')}catch{return 'the seller’s checkout'}};
// seller stats: listingstats/<id> = {views, clicks}. A view = someone played the preview or opened the details (once per visit).
const bump=(id,k)=>{const l=listings.find(x=>x.id===id);if(!fbOk||!l||l.by===state.uid)return;const key=`cs-${k}-${id}`;try{if(sessionStorage.getItem(key))return;sessionStorage.setItem(key,'1')}catch{}
  setDoc(doc(db,'listingstats',id),{[k]:increment(1)},{merge:true}).catch(()=>{})};
$('#listings').addEventListener('click',async e=>{
  const by=e.target.closest('[data-buy]');if(by){bump(by.dataset.buy,'clicks');return}
  const p=e.target.closest('[data-play]');if(p){const l=listings.find(x=>x.id===p.dataset.play);if(l){play(l,p);bump(l.id,'views')}return}
  const o=e.target.closest('[data-open]');if(o){const id=o.dataset.open;open.has(id)?open.delete(id):(open.add(id),bump(id,'views'));render();return}
  const s=e.target.closest('[data-sold]');if(s){const l=listings.find(x=>x.id===s.dataset.sold);if(!l||l.status==='sold')return;
    if(!await confirmDialog('Mark this beat as sold?',`“${l.title}” will come off the market for good — the buyer now owns full rights, so it can’t be relisted.`,'Mark sold'))return;
    s.disabled=true;try{await updateDoc(doc(db,'listings',l.id),{status:'sold'});toast('Marked as sold')}catch(x){toast('Couldn’t update ('+(x?.code||'error')+')')}s.disabled=false;return}
  const d=e.target.closest('[data-del]');if(d){const l=listings.find(x=>x.id===d.dataset.del);if(l){if(player&&player.id===l.id)stop();await deleteListing(l)}return}
});
['mQ'].forEach(id=>$('#'+id).addEventListener('input',render));['mGenre','mMax','mSort','mSold'].forEach(id=>$('#'+id).addEventListener('change',render));
$('#mMine').addEventListener('click',()=>{if(!state.me){signIn();return}filterMine=!filterMine;$('#mMine').setAttribute('aria-pressed',String(filterMine));render()});
$('#mClearSeller').addEventListener('click',()=>{seller='';history.replaceState(null,'',location.pathname);render()});
$('#mGenre').innerHTML='<option value="">All genres</option>'+GENRES.map(g=>`<option>${esc(g)}</option>`).join('');
$('#sGenre').innerHTML=GENRES.map(g=>`<option>${esc(g)}</option>`).join('');

// ---------- selling ----------
let srcBuf=null,mono=null,pStart=0;
const pdrop=$('#pdrop'),pfile=$('#pfile');
pdrop.addEventListener('click',()=>pfile.click());pdrop.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();pfile.click()}});
['dragover','dragenter'].forEach(t=>pdrop.addEventListener(t,e=>{e.preventDefault();pdrop.classList.add('on')}));['dragleave','drop'].forEach(t=>pdrop.addEventListener(t,()=>pdrop.classList.remove('on')));
pdrop.addEventListener('drop',e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f)loadFile(f)});pfile.addEventListener('change',()=>{if(pfile.files[0])loadFile(pfile.files[0]);pfile.value=''});
async function loadFile(f){
  $('#pInfo').textContent='Decoding…';
  try{srcBuf=await ac().decodeAudioData(await f.arrayBuffer())}catch{$('#pInfo').textContent='Couldn’t decode that file. Try WAV or MP3.';srcBuf=null;return}
  const L=srcBuf.length,C=srcBuf.numberOfChannels;mono=new Float32Array(L);for(let c=0;c<C;c++){const d=srcBuf.getChannelData(c);for(let i=0;i<L;i++)mono[i]+=d[i]/C}
  pStart=0;$('#pWave').hidden=false;$('#pStart').max=String(Math.max(0,Math.floor(srcBuf.duration-PMAX)));$('#pStart').value='0';$('#pStartRow').hidden=srcBuf.duration<=PMAX;
  $('#pInfo').textContent=`${f.name.slice(0,48)} · ${srcBuf.duration.toFixed(1)} s${srcBuf.duration>PMAX?` · the preview uses ${PMAX} s of it`:''}`;
  if(!$('#sTitle').value)$('#sTitle').value=f.name.replace(/\.[^.]+$/,'').slice(0,80);drawWave();
  try{const a=await analyze(srcBuf);if(a.bpm&&!$('#sBpm').value)$('#sBpm').value=String(a.bpm);if(a.key&&!$('#sKey').value)$('#sKey').value=a.key;$('#pInfo').textContent+=` · detected ${a.bpm||'?'} BPM, ${a.key||'?'}`}catch{}
}
function drawWave(){const cv=$('#pCanvas'),W=cv.clientWidth,H=cv.clientHeight,dpr=devicePixelRatio||1;if(!W||!mono)return;cv.width=W*dpr;cv.height=H*dpr;const g=cv.getContext('2d');g.scale(dpr,dpr);g.fillStyle='#1a0f07';g.fillRect(0,0,W,H);
  const d=srcBuf.duration,x0=pStart/d*W,x1=Math.min(d,pStart+PMAX)/d*W;g.fillStyle='rgba(226,88,27,.28)';g.fillRect(x0,0,x1-x0,H);g.fillStyle='#f1e6cf';const spp=mono.length/W;
  for(let x=0;x<W;x++){const s=Math.floor(x*spp),e=Math.floor(s+spp),st=Math.max(1,Math.floor(spp/96));let p=0;for(let i=s;i<e;i+=st)p=Math.max(p,Math.abs(mono[i]));g.fillRect(x,H/2-p*H*.45,1,Math.max(1,p*H*.9))}
  g.fillStyle='#e9a92a';g.fillRect(x0,0,2,H);g.fillRect(x1-2,0,2,H)}
new ResizeObserver(drawWave).observe($('#pCanvas'));
$('#pStart').addEventListener('input',e=>{pStart=+e.target.value;$('#pStartV').textContent=`${Math.floor(pStart/60)}:${String(pStart%60).padStart(2,'0')}`;drawWave()});
let audition=null;$('#pPlay').addEventListener('click',()=>{if(!srcBuf)return;if(audition){try{audition.stop()}catch{}audition=null;$('#pPlay').textContent='▶ Hear the preview';return}stop();const c=ac();c.resume&&c.resume();const s=c.createBufferSource();s.buffer=srcBuf;s.connect(c.destination);s.start(0,pStart,Math.min(PMAX,srcBuf.duration-pStart));audition=s;$('#pPlay').textContent='■ Stop';s.onended=()=>{audition=null;$('#pPlay').textContent='▶ Hear the preview'}});
async function renderPreview(){const dur=Math.min(PMAX,srcBuf.duration-pStart),len=Math.round(dur*PSR),oc=new OfflineAudioContext(1,len,PSR),s=oc.createBufferSource();s.buffer=srcBuf;s.connect(oc.destination);s.start(0,pStart,dur);
  const f=(await oc.startRendering()).getChannelData(0).slice();const fi=Math.round(PSR*0.02),fo=Math.min(len,Math.round(PSR*1.5));for(let i=0;i<fi;i++)f[i]*=i/fi;for(let i=0;i<fo;i++)f[len-1-i]*=i/fo;let p=0;for(const v of f)p=Math.max(p,Math.abs(v));if(p>1e-4){const g=0.9/p;for(let i=0;i<len;i++)f[i]*=g}return floatToPCM(f)}

const SK={beat:{note:'Beats are sold outright: one buyer, full exclusive rights, all sales final.',drop:'Drop your beat here',dropN:'Tempo and key are detected automatically',own:'I made this beat (or co-produced it with permission) and I own all the rights I’m selling.',fin:'I’m selling full, exclusive rights to one buyer. The sale is final, and I’ll mark the beat sold as soon as it’s bought — and won’t sell or license it again.',btn:'List my beat'},
  pack:{note:'Sample packs and kits sell to any number of buyers, who get royalty-free use of the sounds in their own music. All sales final.',drop:'Drop a demo of the pack',dropN:'A few of the sounds back to back works best (up to 30 s is used)',own:'I made every sound in this pack (or have the rights to sell them) and they contain no uncleared samples.',fin:'Buyers get royalty-free use of the sounds in their own music. Sales are final, and I’ll deliver the files through my checkout.',btn:'List my pack'}};
function setSellKind(k){sellKind=k;const t=SK[k];document.querySelectorAll('[data-sk]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.sk===k)));
  $('#skNote').textContent=t.note;$('#pdropT').textContent=t.drop;$('#pdropN').textContent=t.dropN;$('#sOwnT').textContent=t.own;$('#sFinalT').textContent=t.fin;$('#sSubmit').textContent=t.btn;
  document.querySelectorAll('.packonly').forEach(x=>x.hidden=k!=='pack');if(k==='pack')loadMyKits()}
document.querySelectorAll('[data-sk]').forEach(b=>b.addEventListener('click',()=>setSellKind(b.dataset.sk)));
async function loadMyKits(){if(!state.uid||myKits.length)return;try{const s=await getDocs(query(collection(db,'packs'),where('by','==',state.uid),limit(50)));myKits=s.docs.map(d=>({id:d.id,...d.data()}));$('#sKit').innerHTML='<option value="">None</option>'+myKits.map(k=>`<option value="${esc(k.id)}">${esc(k.name)}</option>`).join('')}catch(e){console.warn(e)}}
$('#sellForm').addEventListener('submit',async e=>{e.preventDefault();const m=$('#sMsg');m.textContent='';
  if(!state.me){toast('Sign in to sell beats');signIn();return}if(!await ensureProfile()){m.textContent=state.banned?'Your account has been suspended from posting.':'Pick a username first.';return}
  if(!srcBuf){m.textContent='Add a preview file first.';return}
  const title=$('#sTitle').value.trim().slice(0,80);if(!title){m.textContent=`Give the ${sellKind==='pack'?'pack':'beat'} a title.`;return}
  const price=Math.round((+$('#sPrice').value||0)*100)/100,url=$('#sUrl').value.trim().slice(0,300),includes=$('#sIncludes').value.trim().slice(0,200);
  if(!(price>0&&price<=100000)){m.textContent=`Set a price for the ${sellKind==='pack'?'pack':'beat'}.`;return}
  const count=Math.round(+$('#sCount').value||0);if(sellKind==='pack'&&!(count>=1&&count<=10000)){m.textContent='Say how many sounds are in the pack.';return}
  if(!PAY_RE.test(url)){m.textContent='The checkout link must be a Stripe, PayPal, Gumroad, BeatStars, Airbit, Payhip, Ko-fi, Buy Me a Coffee, Lemon Squeezy or Bandcamp link.';return}
  if(!$('#sOwn').checked||!$('#sNoUncleared').checked||!$('#sFinal').checked){m.textContent='Confirm all three boxes before listing.';return}
  const btn=$('#sSubmit');btn.disabled=true;
  try{m.textContent='Encoding the preview…';const pcm=await renderPreview();const id='L'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);const parts=Math.ceil(pcm.length/PART);
    for(let i=0;i<parts;i++){m.textContent=`Uploading preview ${i+1} of ${parts}…`;await setDoc(doc(db,'listingaudio',`${id}-${i}`),{b64:toB64(pcm.slice(i*PART,(i+1)*PART)),sr:PSR,part:i,listing:id,by:state.uid})}
    await setDoc(doc(db,'listings',id),{title,genre:$('#sGenre').value,bpm:$('#sBpm').value.trim().slice(0,6),key:$('#sKey').value.trim().slice(0,16),tags:$('#sTags').value.split(',').map(t=>t.trim().toLowerCase()).filter(Boolean).slice(0,8).map(t=>t.slice(0,24)),
      desc:$('#sDesc').value.trim().slice(0,1000),price,url,includes,rights:$('#sRights').value,status:'available',parts,...(sellKind==='pack'?{kind:'pack',count,format:$('#sFormat').value.trim().slice(0,40),kitRef:$('#sKit').value}:{}),dur:Math.round(pcm.length/PSR*10)/10,by:state.uid,byName:(state.me.displayName||'').slice(0,60),at:serverTimestamp()});
    m.textContent='';toast(sellKind==='pack'?'Your pack is live':'Your beat is live');if(sellKind==='pack'){kindF='pack';document.querySelectorAll('#mKind [data-kind]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.kind==='pack')))}$('#sellForm').reset();srcBuf=null;mono=null;$('#pWave').hidden=true;$('#pInfo').textContent='';
    open.add(id);focusId=id;document.querySelector('#browse').scrollIntoView({behavior:'smooth'})}
  catch(x){console.error(x);m.textContent=x?.code==='resource-exhausted'?'The database quota is used up for today — try again tomorrow.':'Couldn’t list the beat ('+(x?.code||'error')+').'}
  btn.disabled=false});

// ---------- data ----------
onUser(s=>{$('#mMine').hidden=!s.me;render()});onProfiles(render);onComments(render);
if(!fbOk)$('#listings').innerHTML='<div class="empty">Firebase isn’t configured yet.</div>';
else{sub(query(collection(db,'listings'),orderBy('at','desc'),limit(500)),v=>{listings=v;render()},$('#listings'),'market');
  sub(collection(db,'listingstats'),v=>{stats=Object.fromEntries(v.map(x=>[x.id,x]));if(listings.some(l=>l.by===state.uid))render()},null,'stats')}
if(location.hash.startsWith('#L-'))focusId=decodeURIComponent(location.hash.slice(3));
