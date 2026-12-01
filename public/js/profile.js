import { commentBtn, threadHTML, onComments } from './comments.js?v=20261201n';
import { followBtn, onSocial } from './social.js?v=20261201n';
import { reportBtn } from './report.js?v=20261201n';
import { linksHTML } from './socials.js?v=20261201n';
// Profile page: profile.html (you) or profile.html?u=<uid> (anyone). Lists their kits, flips and beats.
import { $, esc, ms } from './core.js?v=20261201n';
import { db, fbOk, state, onUser, signIn, signOutUser, canDelete, collection, query, where, onSnapshot, getDocs, getDoc, doc, limit } from './fb.js?v=20261201n';
import { battlePhase, battleWinners, bracket } from './battlestats.js?v=20261201n';
import { profiles, onProfiles, avatar, editProfile, isVerified } from './profiles.js?v=20261201n';
import { deleteKit, deleteFlip, deleteBeat } from './content.js?v=20261201n';

const param=new URLSearchParams(location.search).get('u');
let uid=null,kits=[],flips=[],beats=[],followers=0,followingN=0,solved=0,unsubs=[],bstats=null;
const date=v=>new Date(ms(v)).toLocaleDateString();

function watch(){
  const t=param||state.uid;if(t===uid)return;
  unsubs.forEach(f=>f());unsubs=[];uid=t;kits=[];flips=[];beats=[];followers=followingN=solved=0;
  if(uid&&fbOk){
    const w=(col,set)=>unsubs.push(onSnapshot(query(collection(db,col),where('by','==',uid)),s=>{set(s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>ms(b.at)-ms(a.at)));render()},e=>console.error(e)));
    w('packs',v=>kits=v);w('flips',v=>flips=v);w('beats',v=>beats=v);
    const n=(q,set)=>unsubs.push(onSnapshot(q,s=>{set(s.size);render()},e=>console.error(e)));
    n(query(collection(db,'follows'),where('target','==',uid)),v=>followers=v);
    n(query(collection(db,'follows'),where('by','==',uid)),v=>followingN=v);
    n(query(collection(db,'idrequests'),where('solvedBy','==',uid)),v=>solved=v);
    bstats=null;loadBattleStats(uid);
  }
  render();
}

// battle wins and tournament titles, worked out from entries + votes (recent ones only, cached for 10 minutes)
async function loadBattleStats(u){
  const key='bstats:'+u;try{const c=JSON.parse(sessionStorage.getItem(key)||'null');if(c&&Date.now()-c.at<600000){bstats=c;render();return}}catch{}
  const out={wins:0,battles:0,titles:0,tours:0,at:Date.now()};
  try{
    const mine=await getDocs(query(collection(db,'battleentries'),where('by','==',u),limit(40)));const ids=[...new Set(mine.docs.map(d=>d.data().battle))].slice(0,12);out.battles=new Set(mine.docs.map(d=>d.data().battle)).size;
    for(const id of ids){const b=await getDoc(doc(db,'battles',id));if(!b.exists()||battlePhase(b.data())!=='done')continue;
      const [es,vs]=await Promise.all([getDocs(query(collection(db,'battleentries'),where('battle','==',id))),getDocs(query(collection(db,'battlevotes'),where('battle','==',id)))]);
      if(battleWinners(es.docs.map(d=>d.data()),vs.docs.map(d=>d.data())).includes(u))out.wins++}
    const su=await getDocs(query(collection(db,'tsignups'),where('by','==',u),limit(20)));const tids=[...new Set(su.docs.map(d=>d.data().t))];out.tours=tids.length;
    for(const id of tids.slice(0,6)){const t=await getDoc(doc(db,'tournaments',id));if(!t.exists())continue;const T={id,...t.data()};
      const q=c=>getDocs(query(collection(db,c),where('t','==',id)));const [a,b2,c2]=await Promise.all([q('tsignups'),q('tentries'),q('tvotes')]);
      if(bracket(T,a.docs.map(d=>d.data()),b2.docs.map(d=>d.data()),c2.docs.map(d=>d.data())).champion===u)out.titles++}
  }catch(e){console.warn('battle stats',e)}
  if(u!==uid)return;bstats=out;try{sessionStorage.setItem(key,JSON.stringify(out))}catch{}render();
}
const section=(title,items,empty,row)=>`<section class="psec"><h2 class="h2s">${title} <span class="count">${items.length}</span></h2>${items.length?`<div class="plist">${items.map(row).join('')}</div>`:`<div class="empty">${empty}</div>`}</section>`;

function render(){
  const box=$('#profile');
  if(!fbOk){box.innerHTML='<div class="empty">Firebase isn’t configured yet.</div>';return}
  if(!uid){box.innerHTML='<div class="card signin-card"><h2 class="h2s">Sign in to see your profile</h2><p>Pick a username and picture, and manage everything you’ve posted.</p><button class="btn" id="pSignIn" type="button">Sign in with Google</button></div>';$('#pSignIn').onclick=signIn;return}
  const p=profiles.get(uid)||{},mine=uid===state.uid,del=canDelete(uid);
  const first=kits[0]||flips[0]||beats[0];const fallback=first&&first.byName;
  document.title=(p.username?'@'+p.username:'Profile')+' · The Chop Shop';
  box.innerHTML=`<div class="phead">
      ${avatar(uid,p.name||fallback,'xl')}
      <div class="pinfo"><h2>${p.username?'@'+esc(p.username):esc(fallback||'Unnamed producer')}${isVerified(uid)?' <span class="vbadge" title="Verified seller" aria-label="Verified seller">✓</span>':''}</h2>${p.name?`<p class="pname">${esc(p.name)}</p>`:''}
        <div class="row stats"><span><b>${kits.length}</b> kits</span><span><b>${flips.length}</b> flips</span><span><b>${beats.length}</b> beats</span><span><b>${followers}</b> followers</span><span><b>${followingN}</b> following</span>${bstats&&(bstats.battles||bstats.tours)?`<span title="Beat battles won / entered"><b>${bstats.wins}</b> battle win${bstats.wins===1?'':'s'}</span>${bstats.titles?`<span title="Tournament titles"><b>${bstats.titles}</b> title${bstats.titles===1?'':'s'} ★</span>`:''}`:''}${solved?`<span title="Sample IDs they named correctly"><b>${solved}</b> IDs solved</span>`:''}</div>${linksHTML(p.links)||(mine?'<p class="note" style="margin:10px 0 0">Add your Instagram, YouTube, SoundCloud and more with <b>Edit profile</b>.</p>':'')}</div>
      ${mine?`<div class="row pact"><button class="btn" id="pEdit" type="button">Edit profile</button><a class="btn alt" href="market.html?seller=${encodeURIComponent(uid)}">My beats for sale</a><button class="btn alt" id="pOut" type="button">Sign out</button></div>`:`<div class="row pact">${followBtn(uid,p.username?'@'+p.username:(fallback||''))}<a class="btn alt" href="market.html?seller=${encodeURIComponent(uid)}">Beats for sale</a>${reportBtn('user',uid,uid,p.username?'@'+p.username:(fallback||''))}</div>`}
    </div>
    ${mine&&!p.username?'<div class="status warn-box">You haven’t picked a username yet. Your posts show your Google name until you do.</div>':''}
    ${section('Kits',kits,mine?'No kits yet. <a href="library.html">Chop something</a>.':'No kits yet.',k=>`<article class="pitem"><div><h3>${esc(k.name)}</h3><div class="note">${(k.chops||[]).length} chops${k.bpm?' · '+esc(k.bpm)+' BPM':''} · ${date(k.at)}</div></div><div class="row"><a class="btn sm alt" href="beats.html?kit=${encodeURIComponent(k.id)}">Make a beat</a>${commentBtn('kit',k.id)}${reportBtn('kit',k.id,uid,k.name)}${del?`<button class="btn sm alt danger" data-dk="${esc(k.id)}">Delete</button>`:''}</div>${threadHTML('kit',k.id,uid)}</article>`)}
    ${section('Flips',flips,mine?'No flips yet. <a href="flips.html">Post one</a>.':'No flips yet.',f=>`<article class="pitem"><div><h3>${esc(f.title)}</h3><div class="note">${esc(f.type)} of ${esc(f.sample)} · ${esc(f.status)} · ${date(f.at)}</div></div><div class="row"><a class="btn sm alt" href="flips.html">View board</a>${reportBtn('flip',f.id,uid,f.title)}${del?`<button class="btn sm alt danger" data-df="${esc(f.id)}">Delete</button>`:''}</div></article>`)}
    ${section('Beats',beats,mine?'No beats yet. <a href="beats.html">Make one</a>.':'No beats yet.',b=>`<article class="pitem"><div><h3>${esc(b.name)}</h3><div class="note">${esc(b.bpm)} BPM · ${date(b.at)}</div></div><div class="row"><a class="btn sm alt" href="beats.html?beat=${encodeURIComponent(b.id)}">Open</a>${commentBtn('beat',b.id)}${reportBtn('beat',b.id,uid,b.name)}${del?`<button class="btn sm alt danger" data-db="${esc(b.id)}">Delete</button>`:''}</div>${threadHTML('beat',b.id,uid)}</article>`)}`;
  $('#pEdit')&&($('#pEdit').onclick=()=>editProfile());
  $('#pOut')&&($('#pOut').onclick=async()=>{await signOutUser();if(!param)location.href='index.html'});
}
$('#profile').addEventListener('click',async e=>{
  const k=e.target.closest('[data-dk]'),f=e.target.closest('[data-df]'),b=e.target.closest('[data-db]');
  if(k){const x=kits.find(i=>i.id===k.dataset.dk);if(x)await deleteKit(x)}
  if(f){const x=flips.find(i=>i.id===f.dataset.df);if(x)await deleteFlip(x)}
  if(b){const x=beats.find(i=>i.id===b.dataset.db);if(x)await deleteBeat(x)}
});
onUser(()=>{watch();render()});onSocial(render);onProfiles(render);onComments(render);
if(!fbOk)render();
