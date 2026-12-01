import { commentBtn, threadHTML, onComments } from './comments.js?v=20261201m';
import { featureBtn } from './featured.js?v=20261201m';
import { saveBtn } from './social.js?v=20261201m';
import { markStep } from './progress.js?v=20261201m';
import { reportBtn } from './report.js?v=20261201m';
// Beat maker: 4 patterns (A-D) of 16 steps chained into a song, built-in synth drum kits (drumkits.js), chop rows
// from a starter or library kit with per-step pitch, WAV/stems/MIDI export, saving, and remixing other beats.
import { $, esc, toast, PADC, ms, download } from './core.js?v=20261201m';
import { byline, onProfiles, ensureProfile, handleOf } from './profiles.js?v=20261201m';
import { deleteBeat } from './content.js?v=20261201m';
import { db, fbOk, state, onUser, sub, needSignIn, canDelete, collection, doc, setDoc, addDoc, deleteDoc, query, orderBy, limit, serverTimestamp } from './fb.js?v=20261201m';
import { ac, getChop, floatToPCM, wav, zip, SR } from './audio.js?v=20261201m';
import { KITS, KIT, DEFAULT_KIT, GM } from './drumkits.js?v=20261201m';
import { starterKits, starterKitBufs, isStarter } from './starterkits.js?v=20261201m';
import { STEPS, NPAT, LETTERS, blankPat, blankRow, encodeRow, decodeRow, songOf, stepDur as sd, trigger as trig, limiter, renderSeq } from './beatengine.js?v=20261201m';
import { takeHandoff } from './handoff.js?v=20261201m';
import { notify } from './notify.js?v=20261201m';
import { embedBtn } from './embedcode.js?v=20261201m';

// presets: a pattern by row id (rows that the current kit doesn't have are skipped), plus an optional kit to switch to
const PRESETS={
  'Boom bap':{bpm:90,swing:.18,p:{kick:'1000000100100000',snare:'0000100000001000',hat:'1010101010101010',ohat:'0000000000000010'}},
  'Lo-fi':{bpm:78,swing:.26,kit:'lofi',p:{kick:'1000001000100000',snare:'0000100000001000',hat:'1011101010111010',snap:'0000000000001000',shaker:'0010001000100010'}},
  'Dusty break':{bpm:94,swing:.2,kit:'dusty',p:{kick:'1000000110100000',snare:'0000100000001001',hat:'1010101010101010',tamb:'0000100000001000',rim:'0000000100000000'}},
  'Trap':{bpm:140,swing:0,p:{kick:'1000000000100100',clap:'0000000010000000',hat:'1111111111111111',ohat:'0000001000000010'}},
  'Trap 808':{bpm:140,swing:0,kit:'trap',p:{sub:'1000000000100100',snare:'0000000010000000',clap:'0000000010000000',hat:'1011101110111111',ohat:'0000001000000000',perc:'0000000000010001'}},
  'Four on the floor':{bpm:122,swing:0,p:{kick:'1000100010001000',clap:'0000100000001000',hat:'0010001000100010',ohat:'0010001000100010'}},
  'House':{bpm:124,swing:.08,kit:'909',p:{kick:'1000100010001000',clap:'0000100000001000',ohat:'0010001000100010',hat:'1010101010101010',ride:'1010101010101010',crash:'1000000000000000'}},
  'Dembow':{bpm:96,swing:0,kit:'808',p:{kick:'1000100010001000',snare:'0001001000010010',hat:'1010101010101010',rim:'0001001000010010'}},
  'Bossa nova':{bpm:132,swing:.05,kit:'latin',p:{kick:'1001100010011000',clave:'1001001000101000',hat:'1111111111111111',congahi:'0010000100100001',congalo:'0000100000001000'}},
  'Afrobeat':{bpm:108,swing:.12,kit:'afro',p:{kick:'1000001000100000',snare:'0000100000001000',hat:'1011101110111011',bell:'1010110101101010',talk:'0000000100000010',log:'1000000010100000'}},
  'Electro funk':{bpm:118,swing:.06,kit:'electro',p:{kick:'1000000010100000',snare:'0000100000001000',hat:'1010101010101010',zap:'0000000000000100',blip:'0010000000100000'}},
  'UK drill':{bpm:142,swing:0,kit:'drill',p:{kick:'1000000000100000',sub:'1000000000100000',slide:'0000000000000100',snare:'0000000010000000',hat:'1010101110101011',rim:'0001000000010000',perc:'0000001000000010'}},
  'Jersey club':{bpm:140,swing:0,kit:'jersey',p:{kick:'1001001010010010',clap:'0000100000001000',hat:'1010101010101010',squeak:'0000000000000010',snap:'0010000000100000'}},
  'Amapiano':{bpm:112,swing:.1,kit:'amapiano',p:{kick:'1000100010001000',log:'0010000100100100',shaker:'1111111111111111',clap:'0000100000001000',wood:'0001000100010001'}},
  'Phonk':{bpm:130,swing:0,kit:'phonk',p:{kick:'1000001000100000',sub:'1000001000100000',snare:'0000100000001000',hat:'1111111111111111',cowbell:'1010001010100010',cowbellhi:'0001000000010001'}},
  'Jungle':{bpm:170,swing:0,kit:'jungle',p:{kick:'1000000000100000',snare:'0000100100001001',ghost:'0010000001000100',hat:'1010101010101010',reese:'1000000000000000'}},
  'One drop':{bpm:75,swing:.12,kit:'dub',p:{kick:'0000000010000000',rim:'0000000010000000',hat:'1010101010101010',bubble:'0010001000100010',siren:'1000000000000000'}},
  'Chiptune':{bpm:150,swing:0,kit:'chip',p:{kick:'1000100010001000',snare:'0000100000001000',hat:'1111111111111111',arp:'1000100010001000',bass:'1000001000100000',coin:'0000000000000010'}},
  'Jazz swing':{bpm:120,swing:.33,kit:'jazz',p:{ride:'1000100110001001',hat:'0000100000001000',kick:'1000100010001000',tap:'0000000100000100'}},
  'Empty':{bpm:90,swing:0,p:{}}};

// ---------- state ----------
let bpm=90,swing=.18,master=.85,playing=false,step=0,nextT=0,timer=null,raf=0;
let rows=[];            // {id,name,kind:'drum'|'chop',buf?,vol,mute,p:[4 patterns][16 steps] (null | pitch)}
let cur=0,mode='loop',song=[0],songPos=0;   // pattern being edited; loop one pattern or play the song chain
let kitId='',kitTemp=false,drumKit=DEFAULT_KIT,packs=[],beats=[],starters=[],remix=null;
const uiQueue=[];
const chokes={};       // per-row choke for chops
const stepDur=i=>sd(bpm,swing,i);
const strToPat=s=>Array.from({length:STEPS},(_,i)=>(s||'')[i]==='1'?0:null);
const hasNotes=r=>r.p.some(pt=>pt.some(v=>v!==null));
function initRows(){rows=KIT[drumKit].rows.map(d=>({id:d.id,name:d.name,kind:'drum',vol:.8,mute:false,p:blankRow()}))}
const drumCount=()=>rows.filter(r=>r.kind==='drum').length;
// switch the built-in kit: rows with the same id keep their notes, volume and mute
function setDrumKit(id,{render=true}={}){
  if(!KIT[id])id=DEFAULT_KIT;const old=new Map(rows.filter(r=>r.kind==='drum').map(r=>[r.id,r]));drumKit=id;
  const drums=KIT[id].rows.map(d=>{const o=old.get(d.id);return {id:d.id,name:d.name,kind:'drum',vol:o?o.vol:.8,mute:o?o.mute:false,p:o?o.p:blankRow()}});
  rows=[...drums,...rows.filter(r=>r.kind==='chop')];
  if(render){renderDrumKits();renderGrid()}
}
function renderDrumKits(){$('#dkits').innerHTML=KITS.map(k=>`<button type="button" class="dkit" data-dkit="${esc(k.id)}" aria-pressed="${k.id===drumKit}"><b>${esc(k.name)}</b><span>${esc(k.blurb)}</span><em>${k.rows.length} sounds</em></button>`).join('')}
const trigger=(c,out,row,t,pitch,live)=>trig(c,out,row,t,pitch,drumKit,live,chokes);

// ---------- transport ----------
let out=null;
const masterOut=()=>{const c=ac();if(!out){out=c.createGain();out.connect(limiter(c)).connect(c.destination)}out.gain.value=master;return out};
const playingPat=()=>mode==='song'?song[songPos%song.length]:cur;
function scheduler(){const c=ac();while(nextT<c.currentTime+.12){const pt=playingPat();for(const r of rows){const v=r.p[pt][step];if(v!==null&&!r.mute)trigger(c,masterOut(),r,nextT,v,true)}uiQueue.push([step,nextT,pt,songPos]);nextT+=stepDur(step);step=(step+1)%STEPS;if(step===0&&mode==='song')songPos=(songPos+1)%song.length}}
function draw(){const c=ac();let curU=null;while(uiQueue.length&&uiQueue[0][1]<=c.currentTime)curU=uiQueue.shift();if(curU)setPlayhead(curU[0],curU[2],curU[3]);if(playing)raf=requestAnimationFrame(draw)}
function setPlayhead(i,pt=cur,sp=-1){document.querySelectorAll('.seq .cell.now').forEach(e=>e.classList.remove('now'));if(i>=0&&pt===cur)document.querySelectorAll(`.seq .cell[data-s="${i}"]`).forEach(e=>e.classList.add('now'));
  document.querySelectorAll('#song .slot').forEach((e,k)=>e.classList.toggle('now',playing&&mode==='song'&&k===sp));document.querySelectorAll('#pats [data-pat]').forEach(e=>e.classList.toggle('live',playing&&+e.dataset.pat===pt))}
function play(){const c=ac();c.resume&&c.resume();playing=true;markStep('beat');step=0;songPos=0;nextT=c.currentTime+.06;uiQueue.length=0;timer=setInterval(scheduler,25);scheduler();raf=requestAnimationFrame(draw);$('#playBtn').textContent='Stop';$('#playBtn').setAttribute('aria-pressed','true')}
function stop(){playing=false;clearInterval(timer);cancelAnimationFrame(raf);setPlayhead(-1);$('#playBtn').textContent='Play';$('#playBtn').setAttribute('aria-pressed','false')}
$('#playBtn').addEventListener('click',()=>playing?stop():play());
document.addEventListener('keydown',e=>{if(e.code==='Space'&&!/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)){e.preventDefault();playing?stop():play()}});

// ---------- controls ----------
const syncControls=()=>{$('#bpm').value=bpm;$('#bpmR').value=bpm;$('#swing').value=Math.round(swing*100);$('#swingV').textContent=Math.round(swing*100)+'%';$('#master').value=Math.round(master*100)};
$('#bpm').addEventListener('change',e=>{bpm=Math.min(200,Math.max(50,+e.target.value||90));syncControls()});
$('#bpmR').addEventListener('input',e=>{bpm=+e.target.value;$('#bpm').value=bpm});
$('#swing').addEventListener('input',e=>{swing=+e.target.value/100;$('#swingV').textContent=e.target.value+'%'});
$('#master').addEventListener('input',e=>{master=+e.target.value/100;if(out)out.gain.value=master});
$('#preset').innerHTML=Object.keys(PRESETS).map(k=>`<option>${esc(k)}</option>`).join('');
$('#preset').addEventListener('change',e=>loadPreset(e.target.value));
// a preset fills the pattern you're editing (so you can build B and C from different grooves)
function loadPreset(name){const p=PRESETS[name];if(!p)return;if(p.kit&&p.kit!==drumKit)setDrumKit(p.kit,{render:false});renderDrumKits();bpm=p.bpm;swing=p.swing;for(const r of rows)r.p[cur]=r.kind==='drum'?strToPat(p.p[r.id]):blankPat();syncControls();renderGrid()}
$('#clearBtn').addEventListener('click',()=>{for(const r of rows)r.p[cur]=blankPat();renderGrid();toast(`Pattern ${LETTERS[cur]} cleared`)});

// ---------- patterns + song ----------
function renderPats(){
  $('#pats').innerHTML=[0,1,2,3].map(i=>`<button type="button" data-pat="${i}" aria-pressed="${i===cur}" class="${rows.some(r=>r.p[i].some(v=>v!==null))?'has':''}" title="Edit pattern ${LETTERS[i]}">${LETTERS[i]}</button>`).join('');
  $('#patCopy').innerHTML=`<option value="">Copy ${LETTERS[cur]} to…</option>`+[0,1,2,3].filter(i=>i!==cur).map(i=>`<option value="${i}">Pattern ${LETTERS[i]}</option>`).join('');
}
function renderSong(){
  $('#modeLoop').setAttribute('aria-pressed',String(mode==='loop'));$('#modeSong').setAttribute('aria-pressed',String(mode==='song'));
  $('#songWrap').hidden=mode!=='song';$('#bars').hidden=mode==='song';
  $('#song').innerHTML=song.map((p,k)=>`<button type="button" class="slot p${p}" data-slot="${k}" title="Bar ${k+1}: pattern ${LETTERS[p]}. Click to change, right-click to remove.">${LETTERS[p]}</button>`).join('');
  $('#songInfo').textContent=`${song.length} bar${song.length>1?'s':''} · ${fmtTime(songSeconds())}`;
}
const songSeconds=()=>{let t=0;for(let i=0;i<song.length*STEPS;i++)t+=stepDur(i%STEPS);return t};
const fmtTime=s=>`${Math.floor(s/60)}:${String(Math.round(s%60)).padStart(2,'0')}`;
$('#pats').addEventListener('click',e=>{const b=e.target.closest('[data-pat]');if(!b)return;cur=+b.dataset.pat;renderGrid()});
$('#patCopy').addEventListener('change',e=>{const to=e.target.value;if(to==='')return;for(const r of rows)r.p[+to]=r.p[cur].slice();e.target.value='';renderPats();toast(`Copied ${LETTERS[cur]} to ${LETTERS[+to]}`)});
$('#modeLoop').addEventListener('click',()=>{mode='loop';renderSong()});
$('#modeSong').addEventListener('click',()=>{mode='song';songPos=0;renderSong()});
document.querySelectorAll('[data-add]').forEach(b=>b.addEventListener('click',()=>{if(song.length>=32){toast('Songs can be up to 32 bars');return}song.push(+b.dataset.add);renderSong()}));
$('#songClear').addEventListener('click',()=>{song=[cur];songPos=0;renderSong()});
$('#song').addEventListener('click',e=>{const s=e.target.closest('[data-slot]');if(!s)return;const k=+s.dataset.slot;song[k]=(song[k]+1)%NPAT;renderSong()});
$('#song').addEventListener('contextmenu',e=>{const s=e.target.closest('[data-slot]');if(!s)return;e.preventDefault();if(song.length>1){song.splice(+s.dataset.slot,1);songPos=0;renderSong()}});

// ---------- grid ----------
const pitchLabel=v=>v===null||v===0?'':(v>0?'+':'')+v;
function renderGrid(){
  $('#seq').innerHTML=rows.map((r,ri)=>`<div class="srow ${r.mute?'muted':''} ${r.kind}" data-r="${ri}">
    <div class="shead">
      <button class="sname" data-aud="${ri}" style="--c:${r.kind==='chop'?PADC[(ri-drumCount())%8]:'var(--ink)'}" title="Audition">${esc(r.name)}</button>
      <button class="mute" data-mute="${ri}" aria-pressed="${r.mute}" title="Mute">M</button>
      <input class="vol" type="range" min="0" max="100" value="${Math.round(r.vol*100)}" data-vol="${ri}" aria-label="${esc(r.name)} volume">
    </div>
    <div class="cells">${r.p[cur].map((v,si)=>`<button class="cell ${v!==null?'on':''} ${si%4===0?'downbeat':''}" data-s="${si}" data-r="${ri}" aria-pressed="${v!==null}" aria-label="${esc(r.name)} step ${si+1}${v?`, pitch ${pitchLabel(v)}`:''}">${r.kind==='chop'?`<i>${pitchLabel(v)}</i>`:''}</button>`).join('')}</div>
  </div>`).join('');
  renderPats();
}
const setCell=(c,r,s)=>{const v=r.p[cur][s];c.classList.toggle('on',v!==null);c.setAttribute('aria-pressed',v!==null);const i=c.querySelector('i');if(i)i.textContent=pitchLabel(v)};
let painting=null,longT=0;
$('#seq').addEventListener('pointerdown',e=>{const c=e.target.closest('.cell');if(!c||e.button===2)return;e.preventDefault();const r=rows[+c.dataset.r],s=+c.dataset.s;
  painting=r.p[cur][s]===null;r.p[cur][s]=painting?0:null;setCell(c,r,s);if(painting&&!playing)trigger(ac(),masterOut(),r,ac().currentTime,0,true);
  if(r.kind==='chop'&&e.pointerType!=='mouse'){clearTimeout(longT);longT=setTimeout(()=>{painting=null;if(r.p[cur][s]===null){r.p[cur][s]=0;setCell(c,r,s)}openPitch(c,r,s)},450)}});
$('#seq').addEventListener('pointerover',e=>{if(painting===null)return;const c=e.target.closest('.cell');if(!c)return;clearTimeout(longT);const r=rows[+c.dataset.r],s=+c.dataset.s;if((r.p[cur][s]!==null)!==painting){r.p[cur][s]=painting?0:null;setCell(c,r,s)}});
addEventListener('pointerup',()=>{const was=painting!==null;painting=null;clearTimeout(longT);if(was)setTimeout(renderPats)});   // after the click lands
// keyboard: Enter/Space toggles, up/down sets the pitch of a chop step
$('#seq').addEventListener('keydown',e=>{const c=e.target.closest('.cell');if(!c)return;const r=rows[+c.dataset.r],s=+c.dataset.s;
  if(e.key==='Enter'||e.key===' '){e.preventDefault();r.p[cur][s]=r.p[cur][s]===null?0:null;setCell(c,r,s);renderPats()}
  else if((e.key==='ArrowUp'||e.key==='ArrowDown')&&r.kind==='chop'){e.preventDefault();const v=r.p[cur][s]??0;r.p[cur][s]=Math.max(-12,Math.min(12,v+(e.key==='ArrowUp'?1:-1)));setCell(c,r,s);trigger(ac(),masterOut(),r,ac().currentTime,r.p[cur][s],true)}});
// right-click (or long-press) a chop step to pick its pitch
$('#seq').addEventListener('contextmenu',e=>{const c=e.target.closest('.cell');if(!c)return;const r=rows[+c.dataset.r],s=+c.dataset.s;if(r.kind!=='chop')return;e.preventDefault();if(r.p[cur][s]===null){r.p[cur][s]=0;setCell(c,r,s)}openPitch(c,r,s)});
function openPitch(cell,r,s){
  closePitch();const pop=document.createElement('div');pop.className='pitchpop';pop.setAttribute('role','dialog');pop.setAttribute('aria-label','Step pitch');
  pop.innerHTML=`<div class="row" style="justify-content:space-between"><b>Step ${s+1} pitch</b><button type="button" class="btn ghost sm" data-pp="off">Remove step</button></div>
    <div class="ppgrid">${Array.from({length:25},(_,k)=>k-12).map(v=>`<button type="button" data-pp="${v}" aria-pressed="${r.p[cur][s]===v}" class="${v===0?'zero':''} ${Math.abs(v)===12?'oct':''}">${v>0?'+':''}${v}</button>`).join('')}</div>
    <p class="note" style="margin:6px 0 0">Semitones up or down from the chop as recorded. ↑/↓ on a step also works.</p>`;
  document.body.appendChild(pop);const b=cell.getBoundingClientRect(),w=pop.offsetWidth;pop.style.left=Math.max(8,Math.min(innerWidth-w-8,b.left+b.width/2-w/2))+'px';pop.style.top=(b.bottom+scrollY+6)+'px';
  pop.addEventListener('click',e=>{const x=e.target.closest('[data-pp]');if(!x)return;if(x.dataset.pp==='off'){r.p[cur][s]=null;setCell(cell,r,s);closePitch();renderPats();return}
    r.p[cur][s]=+x.dataset.pp;setCell(cell,r,s);pop.querySelectorAll('[data-pp]').forEach(y=>y.setAttribute('aria-pressed',String(y===x)));trigger(ac(),masterOut(),r,ac().currentTime,r.p[cur][s],true)});
  setTimeout(()=>addEventListener('pointerdown',outside),0);
}
const outside=e=>{if(!e.target.closest('.pitchpop'))closePitch()};
function closePitch(){document.querySelector('.pitchpop')?.remove();removeEventListener('pointerdown',outside)}
addEventListener('keydown',e=>{if(e.key==='Escape')closePitch()});
$('#seq').addEventListener('click',e=>{
  const a=e.target.closest('[data-aud]');if(a){const r=rows[+a.dataset.aud];trigger(ac(),masterOut(),r,ac().currentTime,0,true);return}
  const m=e.target.closest('[data-mute]');if(m){const r=rows[+m.dataset.mute];r.mute=!r.mute;m.setAttribute('aria-pressed',r.mute);m.closest('.srow').classList.toggle('muted',r.mute)}});
$('#seq').addEventListener('input',e=>{const v=e.target.closest('[data-vol]');if(v)rows[+v.dataset.vol].vol=+v.value/100});

// ---------- kits ----------
function renderKitSelect(){const sel=$('#kit');const curK=kitId;
  sel.innerHTML=`<option value="">No chops: drums only</option>`+(kitTemp?`<option value="__temp">Chops from the chopper (this session)</option>`:'')
    +(starters.length?`<optgroup label="Chop Shop starter kits (royalty-free)">${starters.map(k=>`<option value="${esc(k.id)}">${esc(k.name)} · ${esc(k.key)}</option>`).join('')}</optgroup>`:'')
    +(packs.length?`<optgroup label="Library kits">${packs.map(p=>`<option value="${esc(p.id)}">${esc(p.name)} · ${Array.isArray(p.chops)?p.chops.length:0} chops</option>`).join('')}</optgroup>`:'');
  sel.value=kitTemp?'__temp':packs.some(p=>p.id===curK)||starters.some(k=>k.id===curK)?curK:'';}
const kitKnown=id=>packs.some(p=>p.id===id)||starters.some(k=>k.id===id);
const kitLabel=id=>(packs.find(p=>p.id===id)||starters.find(k=>k.id===id)||{}).name;
function addChopRow(i,name,buf,keep={}){const rid='c'+i;rows.push({id:rid,name,kind:'chop',buf,vol:.85,mute:false,p:keep[rid]?decodeRow(keep[rid]):blankRow()})}
async function loadKit(id,keep={}){
  if(id==='__temp')return;
  rows=rows.filter(r=>r.kind==='drum');kitId='';kitTemp=false;
  if(isStarter(id)){const k=starters.find(x=>x.id===id);kitId=id;$('#kitMsg').textContent='Loading chops…';
    try{(await starterKitBufs(id)).slice(0,8).forEach((c,i)=>addChopRow(i,c.name,c.buf,keep));$('#kitMsg').textContent=`${k?k.name:'Starter kit'} (${k?k.key:''}): ${rows.length-drumCount()} chop rows added. Royalty-free. Right-click a step to change its pitch.`}
    catch(e){console.error(e);kitId='';$('#kitMsg').textContent='That kit couldn’t load. Check your connection and try again.'}
  }else{const p=packs.find(x=>x.id===id);
    if(p){kitId=id;$('#kitMsg').textContent='Loading chops…';
      const chops=(p.chops||[]).slice(0,8);
      for(let i=0;i<chops.length;i++){try{const c=await getChop(chops[i].id);addChopRow(i,`Chop ${i+1}`,c.buf,keep)}catch{}}
      $('#kitMsg').textContent=`${p.name}: ${rows.length-drumCount()} chop rows added. Right-click a step to change its pitch.`;
    }else $('#kitMsg').textContent='Pick a starter kit or a library kit to add chop rows.';}
  renderKitSelect();renderGrid();}
$('#kit').addEventListener('change',e=>loadKit(e.target.value));
$('#dkits').addEventListener('click',e=>{const b=e.target.closest('[data-dkit]');if(!b)return;setDrumKit(b.dataset.dkit);const r=rows.find(x=>x.kind==='drum');if(r&&!playing)trigger(ac(),masterOut(),r,ac().currentTime,0,true)});

// ---------- export ----------
const exportSeq=()=>mode==='song'?song.slice():Array(+$('#bars').value).fill(cur);
const beatFile=()=>($('#beatName').value.trim().replace(/[^\w\- ]+/g,'')||'chop-shop-beat');
$('#exportBtn').addEventListener('click',async()=>{
  const btn=$('#exportBtn');btn.disabled=true;btn.textContent='Rendering…';
  try{const buf=await renderSeq({rows,seq:exportSeq(),bpm,swing,master,drumKit,sr:SR});
    download(new Blob([wav(floatToPCM(buf.getChannelData(0)),SR)],{type:'audio/wav'}),`${beatFile()}-${bpm}bpm${mode==='song'?'-song':''}.wav`);toast(mode==='song'?`Song exported (${song.length} bars)`:'Beat exported')}
  catch(e){console.error(e);toast('Couldn’t render the beat')}
  btn.disabled=false;btn.textContent='Export WAV'});
// stems: every row that has notes in the exported part, rendered on its own, in one .zip
$('#stemsBtn').addEventListener('click',async()=>{
  const seq=exportSeq(),btn=$('#stemsBtn'),used=rows.filter(r=>!r.mute&&seq.some(p=>r.p[p].some(v=>v!==null))&&(r.kind==='drum'||r.buf));
  if(!used.length){toast('Add some notes first');return}
  btn.disabled=true;
  try{const files=[];for(const [i,r] of used.entries()){btn.textContent=`Rendering ${i+1}/${used.length}…`;const b=await renderSeq({rows,seq,bpm,swing,master,drumKit,sr:SR,onlyRow:r,limit:false});files.push({name:`${String(i+1).padStart(2,'0')} ${r.name.replace(/[^\w\- ]+/g,'').trim()||'row'}.wav`,data:new Uint8Array(wav(floatToPCM(b.getChannelData(0)),SR))})}
    download(new Blob([zip(files)],{type:'application/zip'}),`${beatFile()}-${bpm}bpm-stems.zip`);toast(`Exported ${files.length} stems`)}
  catch(e){console.error(e);toast('Couldn’t render the stems')}
  btn.disabled=false;btn.textContent='Stems'});
// MIDI: drums on channel 10 (General MIDI notes); each chop row on its own channel (1-8) with C4 = the chop as
// recorded, so pitched steps come out as notes for a sampler
function midiFile(seq){
  const PPQ=96,vlq=n=>{const b=[n&0x7f];while(n>>=7)b.unshift((n&0x7f)|0x80);return b},str=s=>[...s].map(c=>c.charCodeAt(0));
  const tick=i=>{const s=PPQ/4,sw=Math.round(s*swing);return i*s+(i%2?sw:0)};
  const u32=n=>[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];
  const track=(evs,name)=>{evs.sort((a,b)=>a.t-b.t||a.off-b.off);let last=0;const d=[0,0xff,0x03,...vlq(name.length),...str(name)];
    for(const e of evs){d.push(...vlq(e.t-last),...e.b);last=e.t}d.push(0,0xff,0x2f,0);return [...str('MTrk'),...u32(d.length),...d]};
  const us=Math.round(6e7/bpm),tempo=[0,0xff,0x51,3,(us>>16)&255,(us>>8)&255,us&255];
  const tracks=[];const drums=[];let ci=0;
  for(const r of rows){if(r.mute)continue;const vel=Math.max(1,Math.min(127,Math.round(r.vol*127))),ev=r.kind==='drum'?drums:[],ch=r.kind==='drum'?9:Math.min(8,ci);
    for(let bar=0;bar<seq.length;bar++)for(let s=0;s<STEPS;s++){const v=r.p[seq[bar]][s];if(v===null)continue;const note=r.kind==='drum'?(GM[r.id]||36):60+v,t=bar*PPQ*4+tick(s);ev.push({t,off:0,b:[0x90|ch,note,vel]},{t:t+PPQ/4-4,off:1,b:[0x80|ch,note,0]})}
    if(r.kind==='chop'){if(ev.length)tracks.push(track(ev,r.name.slice(0,40)));ci++}}
  const all=[track(drums,'Drums'),...tracks];
  const head=[...str('MThd'),0,0,0,6,0,1,0,all.length+1,(PPQ>>8)&255,PPQ&255];
  const t0=[...str('MTrk'),...u32(tempo.length+4),...tempo,0,0xff,0x2f,0];
  return new Uint8Array([...head,...t0,...all.flat()]);
}
$('#midiBtn').addEventListener('click',()=>{if(!rows.some(hasNotes)){toast('Add some notes first');return}
  download(new Blob([midiFile(exportSeq())],{type:'audio/midi'}),`${beatFile()}-${bpm}bpm.mid`);toast('MIDI exported: drums on channel 10, each chop on its own channel with C4 as the original pitch.')});

// ---------- save / load / remix ----------
const snapshot=()=>{const pattern={},vols={};for(const r of rows){if(hasNotes(r))pattern[r.id]=encodeRow(r.p);vols[r.id]=Math.round(r.vol*100)/100}
  const s={bpm,swing:Math.round(swing*100)/100,kit:kitTemp?'':kitId,drums:drumKit,pattern,vols};if(mode==='song'||song.length>1)s.song=song.map(i=>LETTERS[i]).join('');
  if(remix){s.remixOf=remix.id;s.remixBy=remix.by;s.remixName=remix.name.slice(0,60)}return s};
function renderRemix(){$('#remixNote').hidden=!remix;if(remix)$('#remixNote').innerHTML=`Remixing “${esc(remix.name)}” by ${esc(handleOf(remix.by,remix.byName))}. Saving posts it as your remix, with credit. <button type="button" class="btn ghost sm" id="remixDrop">Not a remix</button>`}
$('#remixNote').addEventListener('click',e=>{if(e.target.closest('#remixDrop')){remix=null;renderRemix()}});
$('#saveForm').addEventListener('submit',async e=>{e.preventDefault();const m=$('#saveMsg');if(!state.me){needSignIn(m);return}
  if(!await ensureProfile()){m.textContent=state.banned?'Your account has been suspended from posting.':'Pick a username first.';return}
  const name=$('#beatName').value.trim().slice(0,60);if(!name){m.textContent='Name your beat first.';return}
  const s=snapshot();if(!Object.keys(s.pattern).length){m.textContent='Add some steps first.';return}
  try{const ref=await addDoc(collection(db,'beats'),{name,...s,by:state.uid,byName:(state.me.displayName||'').slice(0,60),at:serverTimestamp()});m.textContent='';
    if(remix&&remix.by!==state.uid)notify(remix.by,'remix',`${handleOf(state.uid)} remixed your beat “${remix.name.slice(0,50)}”`,`beats.html?beat=${ref.id}`);
    toast(kitTemp?'Beat saved. The chops came straight from the chopper, so save them as a kit to keep them with the beat.':remix?'Remix saved':'Beat saved');remix=null;renderRemix()}
  catch(err){console.error(err);m.textContent='Couldn’t save ('+(err?.code||'error')+').'}});
async function loadBeat(b,{asRemix=false}={}){stop();bpm=+b.bpm||90;swing=+b.swing||0;const pat=b.pattern||{};setDrumKit(KIT[b.drums]?b.drums:DEFAULT_KIT,{render:false});renderDrumKits();
  if(b.kit&&kitKnown(b.kit))await loadKit(b.kit,pat);else{rows=rows.filter(r=>r.kind==='drum');kitId='';kitTemp=false;renderKitSelect();if(b.kit)toast('That beat’s kit was deleted — loading drums only')}
  for(const r of rows){if(r.kind==='drum')r.p=decodeRow(pat[r.id]);if(b.vols&&b.vols[r.id]!=null)r.vol=+b.vols[r.id]}
  const sg=songOf(b.song);song=sg||[0];mode=sg&&sg.length>1?'song':'loop';cur=0;songPos=0;
  remix=asRemix?{id:b.id,by:b.by,byName:b.byName,name:String(b.name||'beat')}:null;renderRemix();
  $('#beatName').value=asRemix?`${String(b.name||'').slice(0,45)} (remix)`:String(b.name||'').slice(0,60);syncControls();renderGrid();renderSong();scrollTo({top:0,behavior:'smooth'});toast(asRemix?'Loaded as a remix. Change anything, then save.':'Beat loaded')}
function renderBeats(){if(!fbOk)return;const q=$('#beatQ').value.toLowerCase().trim();
  const list=beats.filter(b=>!q||String(b.name).toLowerCase().includes(q));
  $('#beatList').innerHTML=list.length?list.map(b=>{const kit={name:kitLabel(b.kit)},dk=KIT[b.drums]||KIT[DEFAULT_KIT],sg=songOf(b.song),orig=b.remixOf&&beats.find(x=>x.id===b.remixOf),nRemix=beats.filter(x=>x.remixOf===b.id).length;
    return `<article class="beat"><div><h3>${esc(b.name)}</h3><div class="note">${esc(b.bpm)} BPM · ${esc(dk.name)} drums${kit.name?' + '+esc(kit.name):''}${sg&&sg.length>1?` · ${sg.length}-bar song`:''} · ${byline(b.by,b.byName)} · ${new Date(ms(b.at)).toLocaleDateString()}</div>
      ${b.remixOf?`<div class="note remixof">↻ Remix of <a href="beats.html?beat=${esc(b.remixOf)}">“${esc(orig?orig.name:b.remixName||'a beat')}”</a> by ${esc(handleOf(b.remixBy,orig?orig.byName:'someone'))}</div>`:''}${nRemix?`<div class="note">↻ ${nRemix} remix${nRemix>1?'es':''}</div>`:''}</div>
      <div class="row"><button class="btn sm" data-load="${esc(b.id)}">Load</button>${b.by!==state.uid?`<button class="btn alt sm" data-remix="${esc(b.id)}" title="Load a copy to change and save as your remix">Remix</button>`:''}${embedBtn('beat',b.id,b.name)}${featureBtn('beat',b.id,b.name,b.by,b.byName)}${saveBtn('beat',b.id,b.name,`${b.bpm} BPM pattern`)}${commentBtn('beat',b.id)}${reportBtn('beat',b.id,b.by,b.name)}${canDelete(b.by)?`<button class="btn alt sm danger" data-bdel="${esc(b.id)}">Delete</button>`:''}</div>${threadHTML('beat',b.id,b.by)}</article>`}).join(''):`<div class="empty">${beats.length?'No beats match.':'No saved beats yet — make one and save it.'}</div>`}
$('#beatQ').addEventListener('input',renderBeats);
$('#beatList').addEventListener('click',async e=>{const l=e.target.closest('[data-load]'),rx=e.target.closest('[data-remix]'),d=e.target.closest('[data-bdel]');
  if(l){const b=beats.find(x=>x.id===l.dataset.load);if(b)loadBeat(b)}
  if(rx){const b=beats.find(x=>x.id===rx.dataset.remix);if(b)loadBeat(b,{asRemix:true})}
  if(d){const b=beats.find(x=>x.id===d.dataset.bdel);if(b)await deleteBeat(b)}});

// chops sent from the chopper ("Send to beat maker")
async function takeChopper(){
  try{const h=await takeHandoff();const list=h&&h.blob&&h.blob.chops;if(!Array.isArray(list)||!list.length)return;
    rows=rows.filter(r=>r.kind==='drum');kitId='';kitTemp=true;
    for(const [i,c] of list.slice(0,8).entries()){try{addChopRow(i,String(c.name||`Pad ${i+1}`).slice(0,30),await ac().decodeAudioData(await c.blob.arrayBuffer()))}catch{}}
    for(const [i,r] of rows.filter(r=>r.kind==='chop').entries())if(i<4)r.p[cur][i*4]=0;   // a starter pattern: pads 1-4 on the beats
    $('#kitMsg').textContent=`${rows.length-drumCount()} chops from the chopper${h.name?` (${h.name})`:''}. Save them as a kit in the library to keep them with saved beats.`;
    renderKitSelect();renderGrid();toast('Chops loaded from the chopper')}catch(e){console.error(e)}}

// ---------- boot ----------
initRows();renderDrumKits();loadPreset('Boom bap');$('#preset').value='Boom bap';renderKitSelect();renderSong();
$('#kitMsg').textContent='Pick a starter kit or a library kit to add chop rows.';
const qs=new URLSearchParams(location.search),wantKit=qs.get('kit');let kitTried=false;
const wantBeat=qs.get('beat'),wantRemix=qs.get('remix');let beatTried=false,beatsLoaded=false,packsLoaded=false;
if(qs.get('from')==='chopper')takeChopper();
function tryWantKit(){if(wantKit&&!kitTried&&kitKnown(wantKit)){kitTried=true;loadKit(wantKit)}}
let startersDone=false;
starterKits().then(k=>{starters=k;renderKitSelect();renderBeats();tryWantKit();if(!fbOk)$('#kit').disabled=false}).catch(e=>console.warn('Starter kits unavailable',e)).finally(()=>{startersDone=true;tryBeat()});
function tryBeat(){const want=wantBeat||wantRemix;if(!want||beatTried||!beatsLoaded||!packsLoaded||!startersDone)return;const b=beats.find(x=>x.id===want);beatTried=true;if(b)loadBeat(b,{asRemix:!!wantRemix&&b.by!==state.uid});else toast('That beat was deleted')}
onUser(()=>renderBeats());
onProfiles(renderBeats);onComments(renderBeats);
if(!fbOk){$('#beatList').innerHTML='<div class="empty">Firebase isn’t configured yet.</div>';$('#kit').disabled=true}
else{
  sub(query(collection(db,'packs'),orderBy('at','desc'),limit(300)),v=>{packs=v;packsLoaded=true;renderKitSelect();renderBeats();tryBeat();tryWantKit()},null,'library');
  sub(query(collection(db,'beats'),orderBy('at','desc'),limit(200)),v=>{beats=v;renderBeats();beatsLoaded=true;tryBeat()},$('#beatList'),'beats');
}
