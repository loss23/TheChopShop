// Admin page: report queue, all user content, users (ban / reset profile / admin role).
import { notify } from './notify.js?v=20261201m';
import { $, esc, toast, ms, modal, confirmDialog, PADC } from './core.js?v=20261201m';
import { db, fbOk, state, onUser, signIn, collection, doc, getDoc, setDoc, deleteDoc, updateDoc, onSnapshot, query, where, orderBy, limit, serverTimestamp } from './fb.js?v=20261201m';
import { profiles, onProfiles, avatar, byline, handleOf } from './profiles.js?v=20261201m';
import { deleteKit, deleteFlip, deleteBeat, deleteListing, deleteBattle, deleteBattleEntry, deleteTournament } from './content.js?v=20261201m';
import { getChop, playBuf } from './audio.js?v=20261201m';
import { REASONS } from './report.js?v=20261201m';

const REASON=Object.fromEntries(REASONS);
const TYPE_LABEL={kit:'Kit',flip:'Flip',beat:'Beat',listing:'Listing',user:'Profile',idrequest:'Sample ID request',battle:'Beat battle',battleentry:'Battle entry',tournament:'Tournament'};
let tab=location.hash.slice(1)||'reports';
let battles=[],bentries=[],tourns=[],reports=[],packs=[],flips=[],beats=[],listings=[],idreqs=[],banned=[],admins=[],verifiedList=[],started=false;
const date=v=>new Date(ms(v)).toLocaleDateString();
const box=$('#admin');

// ---------- data ----------
function start(){
  if(started)return;started=true;
  const w=(q,set)=>onSnapshot(q,s=>{set(s.docs.map(d=>({id:d.id,...d.data()})));render()},e=>{console.error(e);toast('Admin data error: '+(e?.code||'error'))});
  w(query(collection(db,'reports'),where('status','==','open')),v=>reports=v);
  w(query(collection(db,'packs'),orderBy('at','desc'),limit(500)),v=>packs=v);
  w(query(collection(db,'flips'),orderBy('at','desc'),limit(500)),v=>flips=v);
  w(query(collection(db,'beats'),orderBy('at','desc'),limit(500)),v=>beats=v);
  w(query(collection(db,'listings'),orderBy('at','desc'),limit(500)),v=>listings=v);
  w(query(collection(db,'idrequests'),orderBy('at','desc'),limit(300)),v=>idreqs=v);
  w(query(collection(db,'battles'),orderBy('at','desc'),limit(300)),v=>battles=v);
  w(query(collection(db,'battleentries'),orderBy('at','desc'),limit(500)),v=>bentries=v);
  w(query(collection(db,'tournaments'),orderBy('at','desc'),limit(200)),v=>tourns=v);
  w(collection(db,'verified'),v=>verifiedList=v);
  w(collection(db,'banned'),v=>banned=v);
  w(collection(db,'admins'),v=>admins=v);
}
const findItem=(type,id)=>type==='listing'?listings.find(x=>x.id===id):type==='kit'?packs.find(x=>x.id===id):type==='flip'?flips.find(x=>x.id===id):type==='beat'?beats.find(x=>x.id===id):type==='idrequest'?idreqs.find(x=>x.id===id):type==='battle'?battles.find(x=>x.id===id):type==='battleentry'?bentries.find(x=>x.id===id):type==='tournament'?tourns.find(x=>x.id===id):type==='user'?(profiles.get(id)?{id,...profiles.get(id)}:null):null;
const isBanned=uid=>banned.some(b=>b.id===uid);
const isAdminUid=uid=>admins.some(a=>a.id===uid);

// ---------- actions ----------
async function resolve(type,target,status,action){
  const rs=reports.filter(r=>r.type===type&&r.target===target);
  for(const r of rs){try{await updateDoc(doc(db,'reports',r.id),{status,action:action||status,resolvedBy:state.uid,resolvedAt:serverTimestamp()});
    notify(r.by,'report',status==='removed'?`Thanks for your report. We removed the ${(TYPE_LABEL[type]||'item').toLowerCase()} “${String(r.label||'').slice(0,50)}”.`:`We reviewed your report about “${String(r.label||'').slice(0,50)}” and left it up.`,'')}catch(e){console.error(e)}}
}
async function removeItem(type,item,{ask=true}={}){
  if(type==='kit')return deleteKit(item,{force:!ask});
  if(type==='flip')return deleteFlip(item,[],{force:!ask});
  if(type==='beat')return deleteBeat(item,{force:!ask});
  if(type==='listing')return deleteListing(item,{force:!ask});
  if(type==='user')return resetProfile(item.id,{ask});
  if(type==='battle')return deleteBattle(item,{force:!ask});
  if(type==='battleentry')return deleteBattleEntry(item,{force:!ask});
  if(type==='tournament')return deleteTournament(item,{force:!ask});
  if(type==='idrequest'){if(ask&&!await confirmDialog('Remove this Sample ID request?',`“${item.title}” and its clip will be removed.`))return false;
    try{await deleteDoc(doc(db,'idrequests',item.id));for(let i=0;i<(+item.parts||0);i++){try{await deleteDoc(doc(db,'idaudio',`${item.id}-${i}`))}catch{}}toast('Removed');return true}catch(e){toast('Couldn’t remove ('+(e?.code||'error')+')');return false}}
}
async function resetProfile(uid,{ask=true}={}){
  const p=profiles.get(uid);
  if(ask&&!await confirmDialog('Reset this profile?',`${handleOf(uid,'This user')}’s username, display name and picture will be removed. Their posts stay up, and they’ll be asked to pick a new username next time they sign in.`,'Reset profile'))return false;
  try{if(p&&p.username)await deleteDoc(doc(db,'usernames',p.username));await deleteDoc(doc(db,'users',uid));toast('Profile reset');return true}
  catch(e){console.error(e);toast('Couldn’t reset ('+(e?.code||'error')+')');return false}
}
async function ban(uid){
  if(uid===state.uid){toast('You can’t ban yourself');return}
  const f=document.createElement('div');f.className='pform';
  const n={kits:packs.filter(x=>x.by===uid).length,flips:flips.filter(x=>x.by===uid).length,beats:beats.filter(x=>x.by===uid).length};
  f.innerHTML=`<p style="margin:0">${esc(handleOf(uid,'This user'))} won’t be able to post kits, flips, beats, props, reports or profile changes.</p>
   <div><label for="bReason">Reason (only admins see this)</label><input id="bReason" maxlength="300" placeholder="e.g. repeatedly uploading ripped records"></div>
   <label class="chk"><input type="checkbox" id="bWipe"> Also delete everything they’ve posted (${n.kits} kits, ${n.flips} flips, ${n.beats} beats, ${listings.filter(x=>x.by===uid).length} listings)</label>
   <label class="chk"><input type="checkbox" id="bReset"> Also reset their profile</label>`;
  const ok=await modal({title:'Ban this account?',body:f,ok:'Ban account',danger:true});if(!ok)return;
  const reason=f.querySelector('#bReason').value.trim().slice(0,300),wipe=f.querySelector('#bWipe').checked,reset=f.querySelector('#bReset').checked;
  try{await setDoc(doc(db,'banned',uid),{by:state.uid,reason,at:serverTimestamp()})}catch(e){console.error(e);toast('Couldn’t ban ('+(e?.code||'error')+')');return}
  if(wipe){let n=0;for(const k of packs.filter(x=>x.by===uid))if(await deleteKit(k,{force:true}))n++;for(const x of flips.filter(x=>x.by===uid))if(await deleteFlip(x,[],{force:true}))n++;for(const b of beats.filter(x=>x.by===uid))if(await deleteBeat(b,{force:true}))n++;for(const l of listings.filter(x=>x.by===uid))if(await deleteListing(l,{force:true}))n++;toast(`Banned and removed ${n} posts`)}
  else toast('Account banned');
  if(reset)await resetProfile(uid,{ask:false});
}
async function unban(uid){if(!await confirmDialog('Lift this ban?',`${handleOf(uid,'This user')} will be able to post again.`,'Unban'))return;try{await deleteDoc(doc(db,'banned',uid));toast('Ban lifted')}catch(e){toast('Couldn’t unban ('+(e?.code||'error')+')')}}
async function makeAdmin(uid){if(!await confirmDialog('Make this user an admin?',`${handleOf(uid,'This user')} will be able to see reports, delete anything, ban users and manage admins.`,'Make admin'))return;try{await setDoc(doc(db,'admins',uid),{by:state.uid,at:serverTimestamp()});toast('Admin added')}catch(e){toast('Couldn’t add admin ('+(e?.code||'error')+')')}}
async function removeAdmin(uid){const self=uid===state.uid;if(!await confirmDialog(self?'Remove your own admin role?':'Remove admin role?',self?'You’ll lose access to this page right away.':`${handleOf(uid,'This user')} will lose admin access.`,'Remove admin'))return;try{await deleteDoc(doc(db,'admins',uid));toast('Admin removed');if(self)location.href='index.html'}catch(e){toast('Couldn’t remove ('+(e?.code||'error')+')')}}

// ---------- rendering ----------
const itemSummary=(type,it)=>{
  if(!it)return '<p class="note">This item has already been removed.</p>';
  if(type==='kit')return `<div class="note">${(it.chops||[]).length} chops · rights: <b>${esc(it.rights)}</b>${it.src?' · source: '+esc(it.src):''}</div><div class="pads mini">${(it.chops||[]).slice(0,16).map((c,i)=>`<button class="pad" data-play="${esc(c.id)}" style="background:${PADC[i%8]}" aria-label="Play chop ${i+1}">${i+1}</button>`).join('')}</div>`;
  if(type==='flip')return `<div class="note">${esc(it.type)} of <b>${esc(it.sample)}</b> · ${esc(it.status)}</div>${it.rights?`<p class="note">Rights notes: ${esc(it.rights)}</p>`:''}${/^https:\/\//.test(it.link||'')?`<a href="${esc(it.link)}" target="_blank" rel="noopener">${esc(it.link)}</a>`:''}`;
  if(type==='listing')return `<div class="note">${esc(it.genre||'')}${it.bpm?' · '+esc(it.bpm)+' BPM':''} · ${esc(it.status||'')} · rights: <b>${esc(it.rights||'')}</b></div><div class="note">Full-rights sale · $${esc(it.price??it.licenses?.[0]?.price??'')} → ${esc(String(it.url??it.licenses?.[0]?.url??'').slice(0,90))}</div><a href="market.html?l=${encodeURIComponent(it.id)}">open in market</a>`;
  if(type==='beat')return `<div class="note">${esc(it.bpm)} BPM · <a href="beats.html?beat=${encodeURIComponent(it.id)}">open in beat maker</a></div>`;
  if(type==='idrequest')return `<div class="note">${esc(it.desc||'')}</div>${/^https:\/\//.test(it.link||'')?`<a href="${esc(it.link)}" target="_blank" rel="noopener">${esc(it.link)}</a>`:''} · <a href="sampleid.html#r-${encodeURIComponent(it.id)}">open</a>`;
  if(type==='user')return `<div class="row">${avatar(it.id,it.name,'lg')}<div><b>${esc(it.username?'@'+it.username:'')}</b>${it.name?`<div class="note">${esc(it.name)}</div>`:''}</div></div>`;
  return '';
};
function renderReports(){
  const groups=new Map();for(const r of reports){const k=r.type+'|'+r.target;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r)}
  const list=[...groups.values()].sort((a,b)=>b.length-a.length||ms(b[0].at)-ms(a[0].at));
  if(!list.length)return '<div class="empty">No open reports. All clear.</div>';
  return list.map(rs=>{const r0=rs[0],it=findItem(r0.type,r0.target),owner=r0.owner||(it&&it.by)||'';
    const tally={};rs.forEach(r=>tally[r.reason]=(tally[r.reason]||0)+1);
    return `<article class="rcard" data-type="${esc(r0.type)}" data-target="${esc(r0.target)}" data-owner="${esc(owner)}">
      <div class="rtop"><span class="pill red">${rs.length} report${rs.length>1?'s':''}</span><span class="pill">${TYPE_LABEL[r0.type]||esc(r0.type)}</span><h3>${esc(it?(it.name||it.title||(it.username?'@'+it.username:'')):r0.label||'(removed)')}</h3></div>
      ${owner?`<div class="note">Posted by ${byline(owner)}${isBanned(owner)?' <span class="pill red">banned</span>':''}</div>`:''}
      ${itemSummary(r0.type,it)}
      <div class="reasons">${Object.entries(tally).map(([k,n])=>`<span class="pill warn">${esc(REASON[k]||k)}${n>1?' ×'+n:''}</span>`).join('')}</div>
      <ul class="rnotes">${rs.map(r=>`<li>${byline(r.by)} <span class="note">${date(r.at)}</span>${r.note?`<div>${esc(r.note)}</div>`:''}</li>`).join('')}</ul>
      <div class="row">${it?`<button class="btn sm danger" data-act="remove">${r0.type==='user'?'Reset profile':'Remove '+TYPE_LABEL[r0.type].toLowerCase()}</button>`:`<button class="btn sm" data-act="close">Close reports</button>`}
        <button class="btn sm alt" data-act="dismiss">Dismiss</button>
        ${owner&&owner!==state.uid&&!isBanned(owner)?`<button class="btn sm alt danger" data-act="ban">Ban uploader</button>`:''}
        ${owner?`<a class="btn sm alt" href="profile.html?u=${encodeURIComponent(owner)}">View uploader</a>`:''}</div>
    </article>`}).join('');
}
function renderContent(){
  const q=($('#cQ')?.value||'').toLowerCase().trim(),t=$('#cT')?.value||'';
  const all=[...packs.map(x=>({...x,_t:'kit',_n:x.name})),...flips.map(x=>({...x,_t:'flip',_n:x.title})),...beats.map(x=>({...x,_t:'beat',_n:x.name})),...listings.map(x=>({...x,_t:'listing',_n:x.title}))]
    .filter(x=>(!t||x._t===t)&&(!q||[x._n,x.sample,x.src,handleOf(x.by,x.byName)].join(' ').toLowerCase().includes(q))).sort((a,b)=>ms(b.at)-ms(a.at)).slice(0,200);
  return `<div class="row filters"><input id="cQ" placeholder="Search titles, samples, @usernames" value="${esc(q)}"><select id="cT"><option value="">All types</option><option value="kit"${t==='kit'?' selected':''}>Kits</option><option value="flip"${t==='flip'?' selected':''}>Flips</option><option value="beat"${t==='beat'?' selected':''}>Beats</option><option value="listing"${t==='listing'?' selected':''}>Listings</option></select></div>
  ${all.length?`<div class="atable">${all.map(x=>`<div class="arow"><span class="pill">${TYPE_LABEL[x._t]}</span><b class="aname">${esc(x._n)}</b><span>${byline(x.by,x.byName)}</span><span class="note">${date(x.at)}</span>${reports.some(r=>r.target===x.id)?'<span class="pill red">reported</span>':'<span></span>'}<button class="btn sm alt danger" data-del="${esc(x._t)}" data-id="${esc(x.id)}">Delete</button></div>`).join('')}</div>`:'<div class="empty">Nothing matches.</div>'}`;
}
function renderUsers(){
  const q=($('#uQ')?.value||'').toLowerCase().trim();
  const ids=new Set([...profiles.keys(),...packs.map(x=>x.by),...flips.map(x=>x.by),...beats.map(x=>x.by),...banned.map(b=>b.id),...admins.map(a=>a.id)].filter(Boolean));
  const fallback=uid=>(packs.find(x=>x.by===uid)||flips.find(x=>x.by===uid)||beats.find(x=>x.by===uid)||{}).byName;
  const rows=[...ids].map(uid=>({uid,h:handleOf(uid,fallback(uid)),n:packs.filter(x=>x.by===uid).length+flips.filter(x=>x.by===uid).length+beats.filter(x=>x.by===uid).length}))
    .filter(r=>!q||r.h.toLowerCase().includes(q)).sort((a,b)=>Number(isAdminUid(b.uid))-Number(isAdminUid(a.uid))||Number(isBanned(b.uid))-Number(isBanned(a.uid))||b.n-a.n);
  return `<div class="row filters"><input id="uQ" placeholder="Search @usernames" value="${esc(q)}"></div>
  <div class="atable">${rows.map(r=>{const b=banned.find(x=>x.id===r.uid);return `<div class="arow urow"><span>${byline(r.uid,fallback(r.uid))}</span><span class="note">${r.n} posts</span><span>${isAdminUid(r.uid)?'<span class="pill ok">admin</span>':''}${verifiedList.some(v=>v.id===r.uid)?'<span class="pill ok">verified seller</span>':''}${b?`<span class="pill red" title="${esc(b.reason||'')}">banned</span>`:''}</span>
    <span class="row">${b?`<button class="btn sm alt" data-u="unban" data-uid="${esc(r.uid)}">Unban</button>`:r.uid!==state.uid?`<button class="btn sm alt danger" data-u="ban" data-uid="${esc(r.uid)}">Ban</button>`:''}
    ${profiles.has(r.uid)?`<button class="btn sm alt" data-u="reset" data-uid="${esc(r.uid)}">Reset profile</button>`:''}
    ${verifiedList.some(v=>v.id===r.uid)?`<button class="btn sm alt" data-u="unverify" data-uid="${esc(r.uid)}">Remove verified</button>`:`<button class="btn sm alt" data-u="verify" data-uid="${esc(r.uid)}">Verify seller</button>`}
    ${isAdminUid(r.uid)?`<button class="btn sm alt" data-u="unadmin" data-uid="${esc(r.uid)}">Remove admin</button>`:`<button class="btn sm alt" data-u="admin" data-uid="${esc(r.uid)}">Make admin</button>`}</span></div>`}).join('')||'<div class="empty">No users yet.</div>'}</div>`;
}
function render(){
  if(!fbOk){box.innerHTML='<div class="empty">Firebase isn’t configured yet.</div>';return}
  if(!state.ready){return}
  if(!state.me){box.innerHTML='<div class="card signin-card"><h2 class="h2s">Admins only</h2><p>Sign in with an admin account to moderate the site.</p><button class="btn" id="aIn" type="button">Sign in</button></div>';$('#aIn').onclick=signIn;return}
  if(!state.admin){box.innerHTML='<div class="card signin-card"><h2 class="h2s">Admins only</h2><p>Your account isn’t an admin. An existing admin can give you the role from this page, or the site owner can add your user ID to the <code>admins</code> collection in the Firebase console.</p><p class="note">Your user ID: <code>'+esc(state.uid)+'</code></p></div>';return}
  start();
  const keep=document.activeElement&&document.activeElement.id,pos=keep&&document.activeElement.selectionStart;
  const counts={reports:new Set(reports.map(r=>r.type+r.target)).size,content:packs.length+flips.length+beats.length,users:banned.length};
  box.innerHTML=`<div class="stats-row">
      <div class="stat"><b>${counts.reports}</b><span>open reports</span></div><div class="stat"><b>${packs.length}</b><span>kits</span></div><div class="stat"><b>${flips.length}</b><span>flips</span></div><div class="stat"><b>${beats.length}</b><span>beats</span></div><div class="stat"><b>${banned.length}</b><span>banned</span></div><div class="stat"><b>${admins.length}</b><span>admins</span></div></div>
    <div class="tabs" role="tablist">${[['reports','Reports'+(counts.reports?` (${counts.reports})`:'')],['content','All content'],['users','Users & admins']].map(([k,l])=>`<button role="tab" class="tab" aria-selected="${tab===k}" data-tab="${k}">${l}</button>`).join('')}</div>
    <div class="tabpanel">${tab==='reports'?renderReports():tab==='content'?renderContent():renderUsers()}</div>`;
  if(keep){const el=document.getElementById(keep);if(el){el.focus();try{el.setSelectionRange(pos,pos)}catch{}}}
}

// ---------- events ----------
box.addEventListener('click',async e=>{
  const t=e.target.closest('[data-tab]');if(t){tab=t.dataset.tab;history.replaceState(null,'','#'+tab);render();return}
  const pl=e.target.closest('[data-play]');if(pl){try{const c=await getChop(pl.dataset.play);playBuf(c.buf)}catch{toast('That chop couldn’t load')}return}
  const a=e.target.closest('[data-act]');
  if(a){const card=a.closest('.rcard'),type=card.dataset.type,target=card.dataset.target,owner=card.dataset.owner,it=findItem(type,target);a.disabled=true;
    if(a.dataset.act==='remove'&&it){if(await removeItem(type,it)){await resolve(type,target,'removed');toast('Removed and reports closed')}}
    else if(a.dataset.act==='dismiss'){await resolve(type,target,'dismissed');toast('Reports dismissed')}
    else if(a.dataset.act==='close'){await resolve(type,target,'removed','already-removed')}
    else if(a.dataset.act==='ban'&&owner){await ban(owner)}
    a.disabled=false;return}
  const d=e.target.closest('[data-del]');
  if(d){const type=d.dataset.del,it=findItem(type,d.dataset.id);if(it&&await removeItem(type,it))await resolve(type,it.id,'removed');return}
  const u=e.target.closest('[data-u]');
  if(u){const uid=u.dataset.uid,act=u.dataset.u;
    if(act==='ban')await ban(uid);else if(act==='unban')await unban(uid);else if(act==='reset')await resetProfile(uid);else if(act==='admin')await makeAdmin(uid);else if(act==='unadmin')await removeAdmin(uid);
    else if(act==='verify'){if(await confirmDialog('Verify this seller?',`${handleOf(uid,'This user')} gets a ✓ next to their name everywhere. Only verify sellers you’ve checked deliver what they sell.`,'Verify')){try{await setDoc(doc(db,'verified',uid),{by:state.uid,at:serverTimestamp()});toast('Seller verified')}catch(x){toast('Couldn’t verify ('+(x?.code||'error')+')')}}}
    else if(act==='unverify'){try{await deleteDoc(doc(db,'verified',uid));toast('Verified badge removed')}catch(x){toast('Couldn’t update ('+(x?.code||'error')+')')}}}
});
box.addEventListener('input',e=>{if(e.target.id==='cQ'||e.target.id==='uQ')render()});
box.addEventListener('change',e=>{if(e.target.id==='cT')render()});
addEventListener('hashchange',()=>{tab=location.hash.slice(1)||'reports';render()});
onUser(render);onProfiles(render);render();
