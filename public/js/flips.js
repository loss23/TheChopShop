import { reportBtn } from './report.js?v=20261201l';
import { featureBtn } from './featured.js?v=20261201l';
import { saveBtn, myName } from './social.js?v=20261201l';
import { notify } from './notify.js?v=20261201l';
import { markStep } from './progress.js?v=20261201l';
import { $, esc, safeUrl, toast, ms } from './core.js?v=20261201l';
import { byline, onProfiles, ensureProfile } from './profiles.js?v=20261201l';
import { deleteFlip } from './content.js?v=20261201l';
import { db, fbOk, state, onUser, sub, needSignIn, canDelete, collection, doc, setDoc, addDoc, deleteDoc, query, orderBy, limit, serverTimestamp } from './fb.js?v=20261201l';

let flips=[],props=[];
/* ---------- flips ---------- */
const ST={'Cleared':'ok','Pre-cleared source':'ok','Clearance in progress':'warn','Not cleared — practice only':'red'};
$('#flipForm').addEventListener('submit',async e=>{e.preventDefault();const m=$('#pMsg');if(!state.me){needSignIn(m);return}
 if(!await ensureProfile()){m.textContent=state.banned?'Your account has been suspended from posting.':'Pick a username first.';return}
 const link=$('#pLink').value.trim();if(link&&!safeUrl(link)){m.textContent='Links need to start with https://';return}
 const d={title:$('#pTitle').value.trim().slice(0,80),link:link.slice(0,300),sample:$('#pSample').value.trim().slice(0,120),type:$('#pType').value,bpm:$('#pBpm').value.trim().slice(0,24),status:$('#pStatus').value,rights:$('#pRights').value.trim().slice(0,600),how:$('#pHow').value.trim().slice(0,800),by:state.uid,byName:(state.me.displayName||'').slice(0,60),at:serverTimestamp()};
 if(!d.title||!d.sample){m.textContent='Track and sample are required.';return}
 try{await addDoc(collection(db,'flips'),d);$('#flipForm').reset();m.textContent='';toast('Flip posted');markStep('flip')}catch(err){console.error(err);m.textContent='Couldn’t post ('+(err?.code||'error')+').'}});
function renderFlips(){if(!fbOk)return;const uid=state.uid;const q=$('#flipQ').value.toLowerCase().trim();
 const cnt={},mine={};for(const p of props){cnt[p.flipId]=(cnt[p.flipId]||0)+1;if(p.uid===uid)mine[p.flipId]=1}
 let list=flips.filter(f=>!q||[f.title,f.sample,f.rights,f.how,f.type].join(' ').toLowerCase().includes(q));
 if($('#flipSort').value==='props')list=list.slice().sort((a,b)=>(cnt[b.id]||0)-(cnt[a.id]||0));
 $('#flipList').innerHTML=list.length?list.map(f=>{const u=safeUrl(f.link);return `<article class="flip" id="flip-${esc(f.id)}"><div class="top"><h3 style="margin:0">${u?`<a href="${esc(u)}" target="_blank" rel="noopener">${esc(f.title)}</a>`:esc(f.title)}</h3><span class="row">${f.challenge?'<a class="pill" href="challenge.html">Weekly challenge</a>':''}<span class="pill ${ST[f.status]||''}">${esc(f.status)}</span></span></div>
 <div class="note">${esc(f.type)} of <b>${esc(f.sample)}</b>${f.bpm?' · '+esc(f.bpm):''}</div>
 ${f.how?`<p style="margin:0">${esc(f.how)}</p>`:''}${f.rights?`<div class="status"><b>Rights notes:</b> ${esc(f.rights)}</div>`:''}
 <div class="row" style="justify-content:space-between"><span class="note">${byline(f.by,f.byName)} · ${new Date(ms(f.at)).toLocaleDateString()}</span><span class="row"><button class="btn ${mine[f.id]?'':'alt'} sm" data-prop="${esc(f.id)}" aria-pressed="${!!mine[f.id]}">Props ${cnt[f.id]||0}</button>${saveBtn('flip',f.id,f.title,f.sample)}<a class="btn alt sm" href="find.html?song=${encodeURIComponent(f.sample||'')}">Find owners</a>${featureBtn('flip',f.id,f.title,f.by,f.byName)}${reportBtn('flip',f.id,f.by,f.title)}${canDelete(f.by)?`<button class="btn alt sm danger" data-fdel="${esc(f.id)}">Delete</button>`:''}</span></div></article>`}).join(''):`<div class="empty">${flips.length?'No flips match that search.':'No flips yet — post the first one.'}</div>`}
{const q0=new URLSearchParams(location.search).get('q');if(q0)$('#flipQ').value=q0.slice(0,80)}
$('#flipQ').addEventListener('input',renderFlips);$('#flipSort').addEventListener('change',renderFlips);
$('#flipList').addEventListener('click',async e=>{const p=e.target.closest('[data-prop]'),d=e.target.closest('[data-fdel]');
 if(p){if(!state.me){toast('Sign in to give props');return}const uid=state.uid,fid=p.dataset.prop,ref=doc(db,'props',`${fid}_${uid}`);p.disabled=true;
  try{if(p.getAttribute('aria-pressed')==='true')await deleteDoc(ref);else{await setDoc(ref,{flipId:fid,uid,at:serverTimestamp()});const f=flips.find(x=>x.id===fid);if(f)notify(f.by,'props',`${myName()} gave props to your flip “${f.title}”`,`flips.html?q=${encodeURIComponent(f.title)}`)}}catch{toast('Couldn’t give props')}p.disabled=false}
 if(d){const f=flips.find(x=>x.id===d.dataset.fdel);if(f)await deleteFlip(f,props)}});


onUser(()=>renderFlips());
onProfiles(renderFlips);
if(!fbOk)$('#flipList').innerHTML='<div class="empty">Firebase isn’t configured yet.</div>';
else{
 sub(query(collection(db,'flips'),orderBy('at','desc'),limit(500)),v=>{flips=v;renderFlips()},$('#flipList'),'flips board');
 sub(collection(db,'props'),v=>{props=v;renderFlips()},$('#flipList'),'flips board');
}
