import { $, esc, toast, PADC, flash, ms, confirmClick, download } from './core.js';
import { db, fbOk, state, onUser, sub, who, needSignIn, canDelete, collection, doc, setDoc, deleteDoc, query, orderBy, limit, serverTimestamp } from './fb.js';
import { ac, playBuf, sliceToPCM, toB64, wav, zip, getChop, SR, MAXS } from './audio.js';

let srcBuf=null,mono=null,cuts=[],keep=[],packs=[];
/* ---------- chopper ---------- */
const drop=$('#drop'),file=$('#file');
drop.addEventListener('click',()=>file.click());drop.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();file.click()}});
['dragover','dragenter'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.add('on')}));
['dragleave','drop'].forEach(t=>drop.addEventListener(t,()=>drop.classList.remove('on')));
drop.addEventListener('drop',e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f)load(f)});
file.addEventListener('change',()=>{if(file.files[0])load(file.files[0])});
async function load(f){
 $('#fileInfo').textContent='Decoding…';$('#chopper').hidden=false;
 try{const arr=await f.arrayBuffer();srcBuf=await ac().decodeAudioData(arr);}catch{$('#fileInfo').textContent='Couldn’t decode that file. Try WAV or MP3.';srcBuf=null;return}
 const L=srcBuf.length;mono=new Float32Array(L);for(let ch=0;ch<srcBuf.numberOfChannels;ch++){const d=srcBuf.getChannelData(ch);for(let i=0;i<L;i++)mono[i]+=d[i]/srcBuf.numberOfChannels}
 $('#fileInfo').textContent=`${f.name.slice(0,40)} · ${srcBuf.duration.toFixed(2)} s`;
 if(!$('#kName').value)$('#kName').value=f.name.replace(/\.[^.]+$/,'').slice(0,60);
 even();}
const even=()=>{if(!srcBuf)return;const n=+$('#nSlices').value;cuts=[];for(let i=1;i<n;i++)cuts.push(srcBuf.duration*i/n);syncKeep();render()};
const syncKeep=()=>{const n=cuts.length+1;keep=Array.from({length:n},(_,i)=>keep[i]??true)};
const bounds=()=>{const b=[0,...cuts.slice().sort((a,b)=>a-b),srcBuf.duration];return b.slice(0,-1).map((a,i)=>[a,b[i+1]])};
$('#nSlices').addEventListener('change',()=>{keep=[];even()});$('#reset').addEventListener('click',()=>{keep=[];even()});
$('#snap').addEventListener('click',()=>{if(!srcBuf)return;const sr=srcBuf.sampleRate,hop=256,E=[];for(let i=0;i+hop<mono.length;i+=hop){let s=0;for(let j=0;j<hop;j++)s+=mono[i+j]**2;E.push(s)}
 const flux=E.map((e,i)=>Math.max(0,e-(E[i-1]||0)));const win=Math.round(.12*sr/hop);
 cuts=cuts.map(c=>{const k=Math.round(c*sr/hop);let best=k,bv=-1;for(let j=Math.max(1,k-win);j<Math.min(flux.length,k+win);j++)if(flux[j]>bv){bv=flux[j];best=j}return best*hop/sr});
 cuts=[...new Set(cuts.map(c=>+c.toFixed(4)))].filter(c=>c>0.02&&c<srcBuf.duration-.02);syncKeep();render();toast('Cuts snapped to hits')});
const wv=$('#wave'),wc=$('#waveC');
const drawWave=()=>{if(!srcBuf||!wv.clientWidth)return;const W=wv.clientWidth,H=wv.clientHeight,dpr=devicePixelRatio||1;wc.width=W*dpr;wc.height=H*dpr;const g=wc.getContext('2d');g.scale(dpr,dpr);g.clearRect(0,0,W,H);
 const bs=bounds();bs.forEach(([a,b],i)=>{g.fillStyle=PADC[i%8]+(keep[i]?'33':'0f');g.fillRect(a/srcBuf.duration*W,0,(b-a)/srcBuf.duration*W,H)});
 const step=mono.length/W;g.fillStyle='#f1e6cf';
 for(let x=0;x<W;x++){let mx=0;const s=Math.floor(x*step),e=Math.floor((x+1)*step);for(let i=s;i<e;i+=Math.max(1,Math.floor((e-s)/64)))mx=Math.max(mx,Math.abs(mono[i]));const h=Math.max(1,mx*H*.46);g.fillRect(x,H/2-h,1,h*2)}
 g.fillStyle='#e8a628';cuts.forEach(c=>{const x=c/srcBuf.duration*W;g.fillRect(x-1,0,2,H);g.beginPath();g.moveTo(x-6,0);g.lineTo(x+6,0);g.lineTo(x,9);g.fill()});
 g.font="800 13px 'Work Sans'";bs.forEach(([a],i)=>{g.fillStyle='#e8a628';g.fillText(String(i+1),a/srcBuf.duration*W+5,H-8)})};
const waveRO=new ResizeObserver(drawWave);waveRO.observe(wv);
wv.addEventListener('click',e=>{if(!srcBuf)return;const r=wv.getBoundingClientRect(),t=(e.clientX-r.left)/r.width*srcBuf.duration;const px=srcBuf.duration/r.width;
 const near=cuts.findIndex(c=>Math.abs(c-t)<px*7);if(near>=0)cuts.splice(near,1);else if(cuts.length<15)cuts.push(t);else{toast('16 slices max');return}
 cuts.sort((a,b)=>a-b);keep=[];syncKeep();render()});
const KEYS='1234567890qwerty';
const renderPads=()=>{const bs=bounds();$('#pads').innerHTML=bs.map(([a,b],i)=>`<button class="pad ${keep[i]?'':'off'}" data-i="${i}" style="background:${PADC[i%8]}" aria-label="Play slice ${i+1}">${i+1}<small>${(b-a).toFixed(2)} s · ${KEYS[i]||''}</small><span class="x" data-x="${i}" role="button" aria-label="${keep[i]?'Exclude':'Include'} slice ${i+1}">${keep[i]?'×':'+'}</span></button>`).join('')};
const render=()=>{renderPads();drawWave()};
$('#pads').addEventListener('click',e=>{const x=e.target.closest('[data-x]');if(x){e.stopPropagation();const i=+x.dataset.x;keep[i]=!keep[i];render();return}const p=e.target.closest('.pad');if(!p)return;const [a,b]=bounds()[+p.dataset.i];playBuf(srcBuf,a,b);flash(p)});
document.addEventListener('keydown',e=>{if(!srcBuf||e.metaKey||e.ctrlKey||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;const i=KEYS.indexOf(e.key.toLowerCase());const bs=bounds();if(i>=0&&i<bs.length){playBuf(srcBuf,...bs[i]);flash($(`#pads .pad[data-i="${i}"]`))}});

/* ---------- save kit ---------- */
$('#kitForm').addEventListener('submit',async e=>{e.preventDefault();const msg=$('#kMsg');
 if(!state.me){needSignIn(msg);return}
 if(!srcBuf){msg.textContent='Load and slice a file first.';return}
 if(!$('#kOk').checked){msg.textContent='Confirm you have the right to share these sounds.';return}
 const name=$('#kName').value.trim();if(!name){msg.textContent='Give the kit a name.';return}
 const bs=bounds().filter((_,i)=>keep[i]);if(!bs.length){msg.textContent='Keep at least one slice.';return}
 $('#kSave').disabled=true;const id='k'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);const chops=[];let trimmed=0;
 try{for(let i=0;i<bs.length;i++){msg.textContent=`Saving chop ${i+1} of ${bs.length}…`;const [a,b]=bs[i];if(b-a>MAXS)trimmed++;const pcm=await sliceToPCM(srcBuf,a,b);const cid=`${id}-${i}`;
   await setDoc(doc(db,'chopaudio',cid),{b64:toB64(pcm),sr:SR,pack:id,by:state.uid});chops.push({id:cid,d:+(pcm.length/SR).toFixed(2)})}
  await setDoc(doc(db,'packs',id),{name,src:$('#kSrc').value.trim().slice(0,100),bpm:$('#kBpm').value.trim().slice(0,6),key:$('#kKey').value.trim().slice(0,12),rights:$('#kRights').value,tags:$('#kTags').value.split(',').map(t=>t.trim().toLowerCase()).filter(Boolean).slice(0,8),chops,by:state.uid,byName:(state.me.displayName||'').slice(0,60),at:serverTimestamp()});
  msg.textContent=`Saved ${chops.length} chops${trimmed?` (${trimmed} trimmed to ${MAXS} s)`:''}.`;toast('Kit saved to the library')}
 catch(err){console.error(err);msg.textContent=err?.code==='resource-exhausted'?'The database quota is used up for today — try again tomorrow.':'Couldn’t save the kit ('+(err?.code||'error')+').'}
 $('#kSave').disabled=false});

/* ---------- library ---------- */
const RL={original:['Original','ok'],'royalty-free':['Royalty-free','warn'],cleared:['Cleared','ok']};
function renderPacks(){if(!fbOk)return;const uid=state.uid;const q=$('#libQ').value.toLowerCase().trim(),r=$('#libR').value;
 const list=packs.filter(p=>(!r||p.rights===r)&&(!q||[p.name,p.src,p.key,(p.tags||[]).join(' '),p.bpm].join(' ').toLowerCase().includes(q)));
 $('#packs').innerHTML=list.length?list.map(p=>{const rl=RL[p.rights]||['Unlabeled',''];const ch=Array.isArray(p.chops)?p.chops.slice(0,16):[];
 return `<article class="pack" data-p="${esc(p.id)}"><div class="row" style="justify-content:space-between"><h3>${esc(p.name)}</h3><span class="pill ${rl[1]}">${rl[0]}</span></div>
 <div class="meta">${[p.bpm&&esc(p.bpm)+' BPM',p.key&&esc(p.key),p.src&&esc(p.src)].filter(Boolean).join(' · ')||'&nbsp;'}</div>
 <div class="pads">${ch.map((c,i)=>`<button class="pad" data-c="${esc(c.id)}" style="background:${PADC[i%8]}" aria-label="Play chop ${i+1}">${i+1}<small>${esc(c.d)}s</small></button>`).join('')}</div>
 <div class="meta">${(p.tags||[]).map(t=>'#'+esc(t)).join(' ')}</div>
 <div class="row" style="justify-content:space-between"><span class="meta">by ${esc(who(p.by,p.byName))} · ${new Date(ms(p.at)).toLocaleDateString()}</span><span class="row"><button class="btn sm" data-dl="${esc(p.id)}">Download .zip</button><a class="btn alt sm" href="beats.html?kit=${encodeURIComponent(p.id)}">Make a beat</a>${canDelete(p.by)?`<button class="btn alt sm" data-del="${esc(p.id)}">Delete</button>`:''}</span></div></article>`}).join(''):`<div class="empty">${packs.length?'No kits match that search.':'No kits yet. Chop something above and save the first one.'}</div>`}
$('#libQ').addEventListener('input',renderPacks);$('#libR').addEventListener('change',renderPacks);
$('#packs').addEventListener('click',async e=>{const pad=e.target.closest('[data-c]'),dl=e.target.closest('[data-dl]'),del=e.target.closest('[data-del]');
 if(pad){flash(pad);try{const c=await getChop(pad.dataset.c);playBuf(c.buf)}catch{toast('That chop couldn’t load')}}
 if(dl){const p=packs.find(x=>x.id===dl.dataset.dl);if(!p)return;dl.disabled=true;dl.textContent='Packing…';
  try{const files=[];for(let i=0;i<p.chops.length;i++){const c=await getChop(p.chops[i].id);files.push({name:`${String(i+1).padStart(2,'0')}.wav`,data:wav(c.pcm,c.sr)})}
   const base=String(p.name).replace(/[^\w\- ]+/g,'').trim().slice(0,40)||'chops';download(zip(files),base+'.zip');toast('Kit downloaded')}
  catch{toast('Couldn’t build that download')}
  dl.disabled=false;dl.textContent='Download .zip'}
 if(del){const p=packs.find(x=>x.id===del.dataset.del);if(!p)return;if(!confirmClick(del))return;
  try{for(const c of p.chops||[])await deleteDoc(doc(db,'chopaudio',c.id));await deleteDoc(doc(db,'packs',p.id));toast('Kit deleted')}catch{toast('Couldn’t delete that kit')}}});


onUser(s=>{$('#kSave').disabled=!s.me;renderPacks()});
if(!fbOk){$('#packs').innerHTML='<div class="empty">Firebase isn’t configured yet. You can still chop and audition locally.</div>';$('#kSave').disabled=true}
else sub(query(collection(db,'packs'),orderBy('at','desc'),limit(300)),v=>{packs=v;renderPacks()},$('#packs'),'library');
