import { commentBtn, threadHTML, onComments } from './comments.js?v=20261201l';
import { featureBtn } from './featured.js?v=20261201l';
import { embedBtn } from './embedcode.js?v=20261201l';
import { saveBtn } from './social.js?v=20261201l';
import { takeHandoff } from './handoff.js?v=20261201l';
import { voteBtn, onVotes, counts, weekStart } from './votes.js?v=20261201l';
import { reportBtn } from './report.js?v=20261201l';
import { $, esc, toast, PADC, flash, ms, download } from './core.js?v=20261201l';
import { byline, onProfiles } from './profiles.js?v=20261201l';
import { deleteKit } from './content.js?v=20261201l';
import { db, fbOk, state, onUser, sub, canDelete, collection, query, orderBy, limit } from './fb.js?v=20261201l';
import { playBuf, wav, zip, getChop } from './audio.js?v=20261201l';
import { loadFile as load } from './chopper.js?v=20261201l';
import { starterKits, starterChop, pcmOf, LICENSE } from './starterkits.js?v=20261201l';

let packs=[];
/* ---------- library ---------- */
const RL={original:['Original','ok'],'royalty-free':['Royalty-free','warn'],cleared:['Cleared','ok']};
function renderPacks(){if(!fbOk)return;const uid=state.uid;const q=$('#libQ').value.toLowerCase().trim(),r=$('#libR').value;
 const list=packs.filter(p=>(!r||p.rights===r)&&(!q||[p.name,p.src,p.key,(p.tags||[]).join(' '),p.bpm].join(' ').toLowerCase().includes(q)));const so=$('#libS')?.value||'new';if(so!=='new'){const c=so==='week'?counts(weekStart()):counts();list.sort((x,y)=>(c.get(y.id)||0)-(c.get(x.id)||0)||ms(y.at)-ms(x.at))}
 $('#packs').innerHTML=list.length?list.map(p=>{const rl=RL[p.rights]||['Unlabeled',''];const ch=Array.isArray(p.chops)?p.chops.slice(0,16):[];
 return `<article class="pack" data-p="${esc(p.id)}"><div class="row" style="justify-content:space-between"><h3>${esc(p.name)}</h3><span class="pill ${rl[1]}">${rl[0]}</span></div>
 <div class="meta">${[p.bpm&&esc(p.bpm)+' BPM',p.key&&esc(p.key),p.src&&esc(p.src)].filter(Boolean).join(' · ')||'&nbsp;'}</div>
 <div class="pads">${ch.map((c,i)=>`<button class="pad" data-c="${esc(c.id)}" style="background:${PADC[i%8]}" aria-label="Play chop ${i+1}">${i+1}<small>${esc(c.d)}s</small></button>`).join('')}</div>
 ${(p.tags||[]).length?`<div class="meta tags">${(p.tags||[]).map(t=>'#'+esc(t)).join(' ')}</div>`:''}
 <div class="packby"><span class="meta">${byline(p.by,p.byName)}</span><span class="meta">${new Date(ms(p.at)).toLocaleDateString()}</span></div>
 <div class="packact"><span class="row">${voteBtn(p)}${commentBtn('kit',p.id)}${saveBtn('kit',p.id,p.name,`Kit · ${(p.chops||[]).length} chops`)}</span><span class="row">${embedBtn('kit',p.id,p.name)}${featureBtn('kit',p.id,p.name,p.by,p.byName)}<a class="btn alt sm" href="beats.html?kit=${encodeURIComponent(p.id)}">Make a beat</a><button class="btn sm" data-dl="${esc(p.id)}" title="Download all chops as a .zip of WAVs">↓ .zip</button></span></div>
 <div class="packmore">${reportBtn('kit',p.id,p.by,p.name)}${canDelete(p.by)?`<button class="btn sm ghost danger" data-del="${esc(p.id)}">Delete</button>`:''}</div>${threadHTML('kit',p.id,p.by)}</article>`}).join(''):`<div class="empty">${packs.length?'No kits match that search.':'No kits yet. Chop something above and save the first one.'}</div>`}
{const q0=new URLSearchParams(location.search).get('q');if(q0)$('#libQ').value=q0.slice(0,60)}
$('#libQ').addEventListener('input',renderPacks);$('#libR').addEventListener('change',renderPacks);$('#libS').addEventListener('change',renderPacks);
$('#packs').addEventListener('click',async e=>{const pad=e.target.closest('[data-c]'),dl=e.target.closest('[data-dl]'),del=e.target.closest('[data-del]');
 if(pad){flash(pad);try{const c=await getChop(pad.dataset.c);playBuf(c.buf)}catch{toast('That chop couldn’t load')}}
 if(dl){const p=packs.find(x=>x.id===dl.dataset.dl);if(!p)return;dl.disabled=true;dl.textContent='Packing…';
  try{const files=[];for(let i=0;i<p.chops.length;i++){const c=await getChop(p.chops[i].id);files.push({name:`${String(i+1).padStart(2,'0')}.wav`,data:wav(c.pcm,c.sr)})}
   const base=String(p.name).replace(/[^\w\- ]+/g,'').trim().slice(0,40)||'chops';download(zip(files),base+'.zip');toast('Kit downloaded')}
  catch{toast('Couldn’t build that download')}
  dl.disabled=false;dl.textContent='↓ .zip'}
 if(del){const p=packs.find(x=>x.id===del.dataset.del);if(p)await deleteKit(p)}});


onUser(s=>{$('#kSave').disabled=!s.me;renderPacks()});
onProfiles(renderPacks);onVotes(renderPacks);onComments(renderPacks);
if(!fbOk){$('#packs').innerHTML='<div class="empty">Firebase isn’t configured yet. You can still chop and audition locally.</div>';$('#kSave').disabled=true}
else sub(query(collection(db,'packs'),orderBy('at','desc'),limit(300)),v=>{packs=v;renderPacks()},$('#packs'),'library');

// a record sent from Crate digging ("Chop it")
if(new URLSearchParams(location.search).get('from')==='crate'){(async()=>{try{const h=await takeHandoff();if(h){load(new File([h.blob],h.name,{type:h.blob.type||'audio/mpeg'}));setTimeout(()=>$('#chopper').scrollIntoView({behavior:'smooth',block:'start'}),400)}}catch(e){console.error(e)}})()}

// ---------- Chop Shop starter kits (royalty-free, shipped with the site) ----------
let starters=[];
function renderStarters(){
 $('#starters').innerHTML=starters.map(k=>`<article class="pack starter" data-k="${esc(k.id)}"><div class="row" style="justify-content:space-between"><h3>${esc(k.name)}</h3><span class="pill ok">Royalty-free</span></div>
  <div class="meta">${esc(k.key)} · ${k.chops.length} chops · ${esc(k.blurb)}</div>
  <div class="spads">${k.chops.map((c,i)=>`<button class="pad" data-sk="${esc(k.id)}" data-si="${i}" style="background:${PADC[i%8]}" title="${esc(c.name)} · ${c.d}s"><b>${i+1}</b><small>${esc(c.name)}</small></button>`).join('')}</div>
  <div class="meta tags">${(k.tags||[]).map(t=>'#'+esc(t)).join(' ')}</div>
  <div class="packact"><span class="meta">By The Chop Shop</span><span class="row">${embedBtn('starter',k.id,k.name)}<a class="btn alt sm" href="beats.html?kit=${encodeURIComponent(k.id)}">Make a beat</a><button class="btn sm" data-sdl="${esc(k.id)}" title="Download all chops as a .zip of WAVs">↓ .zip</button></span></div></article>`).join('');
}
starterKits().then(k=>{starters=k;renderStarters()}).catch(()=>{$('#starters').innerHTML='<div class="empty">The starter kits couldn’t load. Check your connection and refresh.</div>'});
$('#starters').addEventListener('click',async e=>{
 const pad=e.target.closest('[data-sk]'),dl=e.target.closest('[data-sdl]');
 if(pad){flash(pad);try{playBuf(await starterChop(pad.dataset.sk,+pad.dataset.si))}catch{toast('That chop couldn’t load')}}
 if(dl){const k=starters.find(x=>x.id===dl.dataset.sdl);if(!k)return;dl.disabled=true;dl.textContent='Packing…';
  try{const files=[];for(let i=0;i<k.chops.length;i++){const b=await starterChop(k.id,i);files.push({name:`${String(i+1).padStart(2,'0')} ${k.chops[i].name.replace(/[^\w\- ]+/g,'').trim()}.wav`,data:wav(pcmOf(b),b.sampleRate)})}
   files.push({name:'LICENSE.txt',data:new TextEncoder().encode(`${k.name} (${k.key}) by The Chop Shop\n${LICENSE}\n`)});
   download(zip(files),`Chop Shop - ${k.name}.zip`);toast('Kit downloaded')}
  catch(err){console.error(err);toast('Couldn’t build that download')}
  dl.disabled=false;dl.textContent='↓ .zip'}
});
