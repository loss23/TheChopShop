// Charts: two boards — Kits (props on kits) and Flips (props on flips) — ranked by props received
// in a week (Mon–Mon, UTC) with chart movement, plus all-time. #flips in the URL opens the Flips board.
import { commentBtn, threadHTML, onComments } from './comments.js?v=20261201b';
import { $, esc, toast, PADC, flash, ms, safeUrl } from './core.js?v=20261201b';
import { db, fbOk, state, onUser, signIn, sub, collection, doc, setDoc, deleteDoc, query, orderBy, limit, serverTimestamp } from './fb.js?v=20261201b';
import { byline, onProfiles } from './profiles.js?v=20261201b';
import { getChop, playBuf } from './audio.js?v=20261201b';
import { onVotes, counts as kitCounts, weekStart, addWeeks, voteBtn } from './votes.js?v=20261201b';
import { reportBtn } from './report.js?v=20261201b';

let packs=[],flips=[],props=[],mode='week',offset=0,board=location.hash==='#flips'?'flips':'kits';
const thisWeek=weekStart();
const fmt=d=>d.toLocaleDateString(undefined,{month:'short',day:'numeric',timeZone:'UTC'});
const RL={original:['Original','ok'],'royalty-free':['Royalty-free','warn'],cleared:['Cleared','ok']};
const ST={'Cleared':'ok','Pre-cleared source':'ok','Clearance in progress':'warn','Not cleared — practice only':'red'};

// props on flips; older props have no timestamp, so they only count all-time
function flipCounts(from=null,to=null){const c=new Map();for(const p of props){if(from||to){if(!p.at)continue;const t=ms(p.at);if(from&&t<from.getTime())continue;if(to&&t>=to.getTime())continue}c.set(p.flipId,(c.get(p.flipId)||0)+1)}return c}
const items=()=>board==='kits'?packs:flips;
const countsFor=(a,b)=>board==='kits'?kitCounts(a,b):flipCounts(a,b);
const ranking=c=>items().map(p=>({p,n:c.get(p.id)||0})).filter(x=>x.n>0).sort((a,b)=>b.n-a.n||ms(a.p.at)-ms(b.p.at));
const myFlipProp=id=>!!state.uid&&props.some(p=>p.flipId===id&&p.uid===state.uid);

function kitEntry(p,n,r,move){const rl=RL[p.rights]||['Unlabeled',''],ch=(p.chops||[]).slice(0,16);
  return `<li class="entry ${r===1?'top':''}">
    <div class="rank"><b>${r}</b>${move}</div>
    <div class="ebody">
      ${r===1?`<span class="crown">${mode==='week'?'CHOP OF THE WEEK':'ALL-TIME #1 KIT'}</span>`:''}
      <div class="row etitle"><h3>${esc(p.name)}</h3><span class="pill ${rl[1]}">${rl[0]}</span></div>
      <div class="note">${byline(p.by,p.byName)}${p.bpm?' · '+esc(p.bpm)+' BPM':''}${p.key?' · '+esc(p.key):''}</div>
      <div class="pads">${ch.map((x,j)=>`<button class="pad" data-c="${esc(x.id)}" style="background:${PADC[j%8]}" aria-label="Play chop ${j+1}">${j+1}</button>`).join('')}</div>
      <div class="row">${voteBtn(p)}${commentBtn('kit',p.id)}<a class="btn alt sm" href="beats.html?kit=${encodeURIComponent(p.id)}">Make a beat</a></div>${threadHTML('kit',p.id,p.by)}
    </div>
    <div class="score"><b>${n}</b><span>${n===1?'prop':'props'}${mode==='week'?'<br>this week':''}</span></div>
  </li>`}
function flipEntry(f,n,r,move){const u=safeUrl(f.link),on=myFlipProp(f.id),own=state.uid&&f.by===state.uid,total=props.reduce((k,p)=>k+(p.flipId===f.id),0);
  return `<li class="entry flipentry ${r===1?'top':''}">
    <div class="rank"><b>${r}</b>${move}</div>
    <div class="ebody">
      ${r===1?`<span class="crown">${mode==='week'?'FLIP OF THE WEEK':'ALL-TIME #1 FLIP'}</span>`:''}
      <div class="row etitle"><h3>${u?`<a href="${esc(u)}" target="_blank" rel="noopener">${esc(f.title)} ↗</a>`:esc(f.title)}</h3><span class="pill ${ST[f.status]||''}">${esc(f.status||'')}</span></div>
      <div class="note">${esc(f.type||'Flip')} of <b>${esc(f.sample)}</b>${f.bpm?' · '+esc(f.bpm):''}</div>
      <div class="note">${byline(f.by,f.byName)}</div>
      ${f.how?`<p class="fhow">${esc(String(f.how).slice(0,220))}${String(f.how).length>220?'…':''}</p>`:''}
      <div class="row"><button type="button" class="btn sm ${on?'':'alt'} vote" data-fprop="${esc(f.id)}" aria-pressed="${on}" ${own?'disabled title="You can’t give props to your own flip"':''}>▲ Props ${total}</button><a class="btn alt sm" href="find.html?song=${encodeURIComponent(f.sample||'')}">Find owners</a>${reportBtn('flip',f.id,f.by,f.title)}</div>
    </div>
    <div class="score"><b>${n}</b><span>${n===1?'prop':'props'}${mode==='week'?'<br>this week':''}</span></div>
  </li>`}

function render(){
  const from=addWeeks(thisWeek,offset),to=addWeeks(from,1);
  const c=mode==='week'?countsFor(from,to):countsFor();
  const rows=ranking(c).slice(0,20);
  const prev=mode==='week'?new Map(ranking(countsFor(addWeeks(from,-1),from)).map((x,i)=>[x.p.id,i+1])):new Map();
  $('#weekLabel').textContent=mode==='week'?`${fmt(from)} – ${fmt(addWeeks(to,-1/7))}`:'All time';$('#weekLabel').title=mode==='week'&&offset===0?'This week':'';
  $('#prevWk').disabled=mode!=='week';$('#nextWk').disabled=mode!=='week'||offset>=0;
  document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.mode===mode)));
  document.querySelectorAll('[data-board]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.board===board)));
  $('#boardNote').textContent=board==='kits'?'Kits ranked by props from other producers.':'Flips ranked by props from other producers.';
  $('#howKits').hidden=board!=='kits';$('#howFlips').hidden=board!=='flips';

  const move=(id,rank)=>{if(mode!=='week')return '';const was=prev.get(id);if(!was)return '<span class="mv new">NEW</span>';if(was===rank)return '<span class="mv same" title="Same as last week">–</span>';return was>rank?`<span class="mv up" title="Up from #${was}">▲${was-rank}</span>`:`<span class="mv down" title="Down from #${was}">▼${rank-was}</span>`};
  const empty=board==='kits'
    ?(mode==='week'&&offset===0?'No props on kits yet this week. Head to the <a href="library.html">library</a>, play some kits and give props to your favorites.':'No kit props in this period.')
    :(mode==='week'&&offset===0?'No props on flips yet this week. Head to the <a href="flips.html">flips board</a> and give props to the flips you love.':'No flip props in this period.');
  $('#chart').innerHTML=rows.length?rows.map(({p,n},i)=>board==='kits'?kitEntry(p,n,i+1,move(p.id,i+1)):flipEntry(p,n,i+1,move(p.id,i+1))).join(''):`<li class="empty">${empty}</li>`;

  // top producers: sum of props on their kits / flips in the same period
  const prod=new Map();for(const {p,n} of ranking(c)){if(!p.by)continue;const x=prod.get(p.by)||{n:0,name:p.byName};x.n+=n;prod.set(p.by,x)}
  const top=[...prod.entries()].sort((a,b)=>b[1].n-a[1].n).slice(0,8);
  $('#producers').innerHTML=top.length?top.map(([uid,x],i)=>`<li><span class="prank">${i+1}</span>${byline(uid,x.name)}<span class="pscore">${x.n}</span></li>`).join(''):'<li class="note">Nobody yet.</li>';
}

$('#chart').addEventListener('click',async e=>{
  const pad=e.target.closest('[data-c]');if(pad){flash(pad);try{const c=await getChop(pad.dataset.c);playBuf(c.buf)}catch{toast('That chop couldn’t load')}return}
  const fp=e.target.closest('[data-fprop]');
  if(fp&&!fp.disabled){if(!state.me){toast('Sign in to give props');signIn();return}if(state.banned){toast('Your account has been suspended from posting.');return}
    const id=fp.dataset.fprop,ref=doc(db,'props',`${id}_${state.uid}`);fp.disabled=true;
    try{myFlipProp(id)?await deleteDoc(ref):await setDoc(ref,{flipId:id,uid:state.uid,at:serverTimestamp()})}catch(x){console.error(x);toast('Couldn’t give props ('+(x?.code||'error')+')')}
    fp.disabled=false}
});
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{mode=b.dataset.mode;if(mode==='week')offset=0;render()}));
document.querySelectorAll('[data-board]').forEach(b=>b.addEventListener('click',()=>{board=b.dataset.board;history.replaceState(null,'',board==='flips'?'#flips':location.pathname+location.search);render()}));
addEventListener('hashchange',()=>{board=location.hash==='#flips'?'flips':'kits';render()});
$('#prevWk').addEventListener('click',()=>{offset--;render()});
$('#nextWk').addEventListener('click',()=>{if(offset<0)offset++;render()});

onVotes(render);onProfiles(render);onComments(render);onUser(render);
if(!fbOk)$('#chart').innerHTML='<li class="empty">Firebase isn’t configured yet.</li>';
else{
  sub(query(collection(db,'packs'),orderBy('at','desc'),limit(500)),v=>{packs=v;render()},$('#chart'),'charts');
  sub(query(collection(db,'flips'),orderBy('at','desc'),limit(500)),v=>{flips=v;render()},null,'charts');
  sub(collection(db,'props'),v=>{props=v;render()},null,'charts');
}
