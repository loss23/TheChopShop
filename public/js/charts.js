import { commentBtn, threadHTML, onComments } from './comments.js?v=20261130c';
// Chop charts: kits ranked by props received in a week (Mon–Mon, UTC), with chart movement, plus all-time.
import { $, esc, toast, PADC, flash, ms } from './core.js?v=20261130c';
import { db, fbOk, sub, collection, query, orderBy, limit } from './fb.js?v=20261130c';
import { byline, onProfiles, handleOf } from './profiles.js?v=20261130c';
import { getChop, playBuf } from './audio.js?v=20261130c';
import { onVotes, counts, weekStart, addWeeks, voteBtn } from './votes.js?v=20261130c';

let packs=[],mode='week',offset=0; // offset: 0 = this week, -1 = last week, …
const thisWeek=weekStart();
const fmt=d=>d.toLocaleDateString(undefined,{month:'short',day:'numeric',timeZone:'UTC'});
const RL={original:['Original','ok'],'royalty-free':['Royalty-free','warn'],cleared:['Cleared','ok']};

function ranking(c){
  return packs.map(p=>({p,n:c.get(p.id)||0})).filter(x=>x.n>0).sort((a,b)=>b.n-a.n||ms(a.p.at)-ms(b.p.at));
}
function render(){
  const from=addWeeks(thisWeek,offset),to=addWeeks(from,1);
  const c=mode==='week'?counts(from,to):counts();
  const rows=ranking(c).slice(0,20);
  const prev=mode==='week'?new Map(ranking(counts(addWeeks(from,-1),from)).map((x,i)=>[x.p.id,i+1])):new Map();
  $('#weekLabel').textContent=mode==='week'?`${fmt(from)} – ${fmt(addWeeks(to,-1/7))}`:'All time';$('#weekLabel').title=mode==='week'&&offset===0?'This week':'';
  $('#prevWk').disabled=mode!=='week';$('#nextWk').disabled=mode!=='week'||offset>=0;
  document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.mode===mode)));

  const move=(id,rank)=>{if(mode!=='week')return '';const was=prev.get(id);if(!was)return '<span class="mv new">NEW</span>';if(was===rank)return '<span class="mv same" title="Same as last week">–</span>';return was>rank?`<span class="mv up" title="Up from #${was}">▲${was-rank}</span>`:`<span class="mv down" title="Down from #${was}">▼${rank-was}</span>`};
  $('#chart').innerHTML=rows.length?rows.map(({p,n},i)=>{const r=i+1,rl=RL[p.rights]||['Unlabeled',''],ch=(p.chops||[]).slice(0,16);
    return `<li class="entry ${r===1?'top':''}">
      <div class="rank"><b>${r}</b>${move(p.id,r)}</div>
      <div class="ebody">
        ${r===1?`<span class="crown">${mode==='week'?'CHOP OF THE WEEK':'ALL-TIME #1'}</span>`:''}
        <div class="row etitle"><h3>${esc(p.name)}</h3><span class="pill ${rl[1]}">${rl[0]}</span></div>
        <div class="note">${byline(p.by,p.byName)}${p.bpm?' · '+esc(p.bpm)+' BPM':''}${p.key?' · '+esc(p.key):''}</div>
        <div class="pads">${ch.map((x,j)=>`<button class="pad" data-c="${esc(x.id)}" style="background:${PADC[j%8]}" aria-label="Play chop ${j+1}">${j+1}</button>`).join('')}</div>
        <div class="row">${voteBtn(p)}${commentBtn('kit',p.id)}<a class="btn alt sm" href="beats.html?kit=${encodeURIComponent(p.id)}">Make a beat</a></div>${threadHTML('kit',p.id,p.by)}
      </div>
      <div class="score"><b>${n}</b><span>${n===1?'prop':'props'}${mode==='week'?'<br>this week':''}</span></div>
    </li>`}).join(''):`<li class="empty">${mode==='week'&&offset===0?'No props yet this week. Head to the <a href="library.html">library</a>, play some kits and give props to your favorites.':'No props in this period.'}</li>`;

  // top producers: sum of props on their kits in the same period
  const prod=new Map();for(const {p,n} of ranking(c)){if(!p.by)continue;const x=prod.get(p.by)||{n:0,kits:0,name:p.byName};x.n+=n;x.kits++;prod.set(p.by,x)}
  const top=[...prod.entries()].sort((a,b)=>b[1].n-a[1].n).slice(0,8);
  $('#producers').innerHTML=top.length?top.map(([uid,x],i)=>`<li><span class="prank">${i+1}</span>${byline(uid,x.name)}<span class="pscore">${x.n}</span></li>`).join(''):'<li class="note">Nobody yet.</li>';
}

$('#chart').addEventListener('click',async e=>{const pad=e.target.closest('[data-c]');if(!pad)return;flash(pad);try{const c=await getChop(pad.dataset.c);playBuf(c.buf)}catch{toast('That chop couldn’t load')}});
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{mode=b.dataset.mode;if(mode==='week')offset=0;render()}));
$('#prevWk').addEventListener('click',()=>{offset--;render()});
$('#nextWk').addEventListener('click',()=>{if(offset<0)offset++;render()});

onVotes(render);onProfiles(render);onComments(render);
if(!fbOk)$('#chart').innerHTML='<li class="empty">Firebase isn’t configured yet.</li>';
else sub(query(collection(db,'packs'),orderBy('at','desc'),limit(500)),v=>{packs=v;render()},$('#chart'),'charts');
