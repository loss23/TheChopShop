import { commentBtn, threadHTML, onComments } from './comments.js?v=20261201k';
import { saveBtn } from './social.js?v=20261201k';
import { markStep } from './progress.js?v=20261201k';
import { reportBtn } from './report.js?v=20261201k';
// Beat maker: 16-step sequencer with built-in synth drum kits (drumkits.js) + chop rows from a library kit.
import { $, esc, toast, PADC, ms, download } from './core.js?v=20261201k';
import { byline, onProfiles, ensureProfile } from './profiles.js?v=20261201k';
import { deleteBeat } from './content.js?v=20261201k';
import { db, fbOk, state, onUser, sub, needSignIn, canDelete, collection, doc, setDoc, addDoc, deleteDoc, query, orderBy, limit, serverTimestamp } from './fb.js?v=20261201k';
import { ac, getChop, floatToPCM, wav, zip, SR } from './audio.js?v=20261201k';
import { KITS, KIT, DEFAULT_KIT, playDrum, GM } from './drumkits.js?v=20261201k';
import { starterKits, starterKitBufs, isStarter } from './starterkits.js?v=20261201k';

const STEPS=16;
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
let rows=[];            // {id,name,kind:'drum'|'chop',buf?,vol,mute,steps:boolean[]}
let kitId='',drumKit=DEFAULT_KIT,packs=[],beats=[],starters=[];
const uiQueue=[];
const lastSrc={};      // per-row choke for chops

const blank=()=>Array(STEPS).fill(false);
const fromStr=s=>Array.from({length:STEPS},(_,i)=>(s||'')[i]==='1');
const toStr=a=>a.map(b=>b?'1':'0').join('');
function initRows(){rows=KIT[drumKit].rows.map(d=>({id:d.id,name:d.name,kind:'drum',vol:.8,mute:false,steps:blank()}))}
const drumCount=()=>rows.filter(r=>r.kind==='drum').length;
// switch the built-in kit: rows with the same id keep their steps, volume and mute
function setDrumKit(id,{render=true}={}){
  if(!KIT[id])id=DEFAULT_KIT;const old=new Map(rows.filter(r=>r.kind==='drum').map(r=>[r.id,r]));drumKit=id;
  const drums=KIT[id].rows.map(d=>{const o=old.get(d.id);return {id:d.id,name:d.name,kind:'drum',vol:o?o.vol:.8,mute:o?o.mute:false,steps:o?o.steps:blank()}});
  rows=[...drums,...rows.filter(r=>r.kind==='chop')];
  if(render){renderDrumKits();renderGrid()}
}
function renderDrumKits(){$('#dkits').innerHTML=KITS.map(k=>`<button type="button" class="dkit" data-dkit="${esc(k.id)}" aria-pressed="${k.id===drumKit}"><b>${esc(k.name)}</b><span>${esc(k.blurb)}</span><em>${k.rows.length} sounds</em></button>`).join('')}

function trigger(c,out,row,t,live){
  if(row.kind==='drum'){playDrum(drumKit,row.id,c,out,t,row.vol);return}
  if(!row.buf)return;
  if(live&&lastSrc[row.id]){try{lastSrc[row.id].stop(t)}catch{}}
  const s=c.createBufferSource();s.buffer=row.buf;const g=c.createGain();g.gain.value=row.vol;s.connect(g).connect(out);s.start(t);if(live)lastSrc[row.id]=s;
}

// ---------- transport ----------
let out=null;
// master bus: volume into a gentle limiter, so drums plus rich chord chops don't clip
function limiter(c){const l=c.createDynamicsCompressor();l.threshold.value=-4;l.knee.value=3;l.ratio.value=16;l.attack.value=0.002;l.release.value=0.12;return l}
const masterOut=()=>{const c=ac();if(!out){out=c.createGain();out.connect(limiter(c)).connect(c.destination)}out.gain.value=master;return out};
const stepDur=i=>{const s=60/bpm/4;return i%2===0?s*(1+swing):s*(1-swing)};
const anySolo=()=>false;
function scheduler(){const c=ac();while(nextT<c.currentTime+.12){for(const r of rows)if(r.steps[step]&&!r.mute)trigger(c,masterOut(),r,nextT,true);uiQueue.push([step,nextT]);nextT+=stepDur(step);step=(step+1)%STEPS}}
function draw(){const c=ac();let cur=null;while(uiQueue.length&&uiQueue[0][1]<=c.currentTime)cur=uiQueue.shift()[0];if(cur!==null)setPlayhead(cur);if(playing)raf=requestAnimationFrame(draw)}
function setPlayhead(i){document.querySelectorAll('.seq .cell.now').forEach(e=>e.classList.remove('now'));document.querySelectorAll(`.seq .cell[data-s="${i}"]`).forEach(e=>e.classList.add('now'))}
function play(){const c=ac();c.resume&&c.resume();playing=true;markStep('beat');step=0;nextT=c.currentTime+.06;uiQueue.length=0;timer=setInterval(scheduler,25);scheduler();raf=requestAnimationFrame(draw);$('#playBtn').textContent='Stop';$('#playBtn').setAttribute('aria-pressed','true')}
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
function loadPreset(name){const p=PRESETS[name];if(!p)return;if(p.kit&&p.kit!==drumKit)setDrumKit(p.kit,{render:false});renderDrumKits();bpm=p.bpm;swing=p.swing;for(const r of rows)r.steps=r.kind==='drum'?fromStr(p.p[r.id]):blank();syncControls();renderGrid()}
$('#clearBtn').addEventListener('click',()=>{for(const r of rows)r.steps=blank();renderGrid()});

// ---------- grid ----------
function renderGrid(){
  $('#seq').innerHTML=rows.map((r,ri)=>`<div class="srow ${r.mute?'muted':''}" data-r="${ri}">
    <div class="shead">
      <button class="sname" data-aud="${ri}" style="--c:${r.kind==='chop'?PADC[(ri-drumCount())%8]:'var(--ink)'}" title="Audition">${esc(r.name)}</button>
      <button class="mute" data-mute="${ri}" aria-pressed="${r.mute}" title="Mute">M</button>
      <input class="vol" type="range" min="0" max="100" value="${Math.round(r.vol*100)}" data-vol="${ri}" aria-label="${esc(r.name)} volume">
    </div>
    <div class="cells">${r.steps.map((on,si)=>`<button class="cell ${on?'on':''} ${si%4===0?'downbeat':''}" data-s="${si}" data-r="${ri}" aria-pressed="${on}" aria-label="${esc(r.name)} step ${si+1}"></button>`).join('')}</div>
  </div>`).join('');
}
let painting=null;
$('#seq').addEventListener('pointerdown',e=>{const c=e.target.closest('.cell');if(!c)return;e.preventDefault();const r=rows[+c.dataset.r],s=+c.dataset.s;painting=!r.steps[s];r.steps[s]=painting;c.classList.toggle('on',painting);c.setAttribute('aria-pressed',painting);if(painting&&!playing)trigger(ac(),masterOut(),r,ac().currentTime,true)});
$('#seq').addEventListener('pointerover',e=>{if(painting===null)return;const c=e.target.closest('.cell');if(!c)return;const r=rows[+c.dataset.r],s=+c.dataset.s;if(r.steps[s]!==painting){r.steps[s]=painting;c.classList.toggle('on',painting);c.setAttribute('aria-pressed',painting)}});
addEventListener('pointerup',()=>{painting=null});
$('#seq').addEventListener('keydown',e=>{const c=e.target.closest('.cell');if(!c||(e.key!=='Enter'&&e.key!==' '))return;e.preventDefault();const r=rows[+c.dataset.r],s=+c.dataset.s;r.steps[s]=!r.steps[s];c.classList.toggle('on',r.steps[s]);c.setAttribute('aria-pressed',r.steps[s])});
$('#seq').addEventListener('click',e=>{
  const a=e.target.closest('[data-aud]');if(a){const r=rows[+a.dataset.aud];trigger(ac(),masterOut(),r,ac().currentTime,true);return}
  const m=e.target.closest('[data-mute]');if(m){const r=rows[+m.dataset.mute];r.mute=!r.mute;m.setAttribute('aria-pressed',r.mute);m.closest('.srow').classList.toggle('muted',r.mute)}});
$('#seq').addEventListener('input',e=>{const v=e.target.closest('[data-vol]');if(v)rows[+v.dataset.vol].vol=+v.value/100});

// ---------- kits ----------
function renderKitSelect(){const sel=$('#kit');const cur=kitId;
  sel.innerHTML=`<option value="">No chops: drums only</option>`
    +(starters.length?`<optgroup label="Chop Shop starter kits (royalty-free)">${starters.map(k=>`<option value="${esc(k.id)}">${esc(k.name)} · ${esc(k.key)}</option>`).join('')}</optgroup>`:'')
    +(packs.length?`<optgroup label="Library kits">${packs.map(p=>`<option value="${esc(p.id)}">${esc(p.name)} · ${Array.isArray(p.chops)?p.chops.length:0} chops</option>`).join('')}</optgroup>`:'');
  sel.value=packs.some(p=>p.id===cur)||starters.some(k=>k.id===cur)?cur:'';}
const kitKnown=id=>packs.some(p=>p.id===id)||starters.some(k=>k.id===id);
const kitLabel=id=>(packs.find(p=>p.id===id)||starters.find(k=>k.id===id)||{}).name;
async function loadKit(id,keepSteps={}){
  rows=rows.filter(r=>r.kind==='drum');kitId='';
  const add=(i,name,buf)=>{const rid='c'+i;rows.push({id:rid,name,kind:'chop',buf,vol:.85,mute:false,steps:fromStr(keepSteps[rid])})};
  if(isStarter(id)){const k=starters.find(x=>x.id===id);kitId=id;$('#kitMsg').textContent='Loading chops…';
    try{(await starterKitBufs(id)).slice(0,8).forEach((c,i)=>add(i,c.name,c.buf));$('#kitMsg').textContent=`${k?k.name:'Starter kit'} (${k?k.key:''}): ${rows.length-drumCount()} chop rows added. Royalty-free.`}
    catch(e){console.error(e);kitId='';$('#kitMsg').textContent='That kit couldn’t load. Check your connection and try again.'}
  }else{const p=packs.find(x=>x.id===id);
    if(p){kitId=id;$('#kitMsg').textContent='Loading chops…';
      const chops=(p.chops||[]).slice(0,8);
      for(let i=0;i<chops.length;i++){try{const c=await getChop(chops[i].id);add(i,`Chop ${i+1}`,c.buf)}catch{}}
      $('#kitMsg').textContent=`${p.name}: ${rows.length-drumCount()} chop rows added`;
    }else $('#kitMsg').textContent='Pick a starter kit or a library kit to add chop rows.';}
  $('#kit').value=kitId;renderGrid();}
$('#kit').addEventListener('change',e=>loadKit(e.target.value));
$('#dkits').addEventListener('click',e=>{const b=e.target.closest('[data-dkit]');if(!b)return;setDrumKit(b.dataset.dkit);const r=rows.find(x=>x.kind==='drum');if(r&&!playing)trigger(ac(),masterOut(),r,ac().currentTime,true)});

// ---------- export ----------
$('#exportBtn').addEventListener('click',async()=>{
  const bars=+$('#bars').value,btn=$('#exportBtn');btn.disabled=true;btn.textContent='Rendering…';
  try{let len=0;for(let i=0;i<STEPS*bars;i++)len+=stepDur(i%STEPS);const total=Math.ceil((len+1.5)*SR);
    const oc=new OfflineAudioContext(1,total,SR);const g=oc.createGain();g.gain.value=master;g.connect(limiter(oc)).connect(oc.destination);
    let t=0;for(let i=0;i<STEPS*bars;i++){const s=i%STEPS;for(const r of rows)if(r.steps[s]&&!r.mute)trigger(oc,g,r,t,false);t+=stepDur(s)}
    const buf=await oc.startRendering();download(new Blob([wav(floatToPCM(buf.getChannelData(0)),SR)],{type:'audio/wav'}),($('#beatName').value.trim().replace(/[^\w\- ]+/g,'')||'chop-shop-beat')+`-${bpm}bpm.wav`);toast('Beat exported')}
  catch(e){console.error(e);toast('Couldn’t render the beat')}
  btn.disabled=false;btn.textContent='Export WAV'});

// stems: every row that has notes, rendered on its own, in one .zip
const beatFile=()=>($('#beatName').value.trim().replace(/[^\w\- ]+/g,'')||'chop-shop-beat');
async function renderRow(row,bars){let len=0;for(let i=0;i<STEPS*bars;i++)len+=stepDur(i%STEPS);const oc=new OfflineAudioContext(1,Math.ceil((len+1.5)*SR),SR);const g=oc.createGain();g.gain.value=master;g.connect(oc.destination);
  let t=0;for(let i=0;i<STEPS*bars;i++){const s=i%STEPS;if(row.steps[s])trigger(oc,g,row,t,false);t+=stepDur(s)}return (await oc.startRendering()).getChannelData(0)}
$('#stemsBtn').addEventListener('click',async()=>{
  const bars=+$('#bars').value,btn=$('#stemsBtn'),used=rows.filter(r=>!r.mute&&r.steps.some(Boolean)&&(r.kind==='drum'||r.buf));
  if(!used.length){toast('Add some notes first');return}
  btn.disabled=true;btn.textContent='Rendering…';
  try{const files=[];for(const [i,r] of used.entries()){btn.textContent=`Rendering ${i+1}/${used.length}…`;files.push({name:`${String(i+1).padStart(2,'0')} ${r.name.replace(/[^\w\- ]+/g,'').trim()||'row'}.wav`,data:new Uint8Array(wav(floatToPCM(await renderRow(r,bars)),SR))})}
    download(new Blob([zip(files)],{type:'application/zip'}),`${beatFile()}-${bpm}bpm-stems.zip`);toast(`Exported ${files.length} stems`)}
  catch(e){console.error(e);toast('Couldn’t render the stems')}
  btn.disabled=false;btn.textContent='Stems'});

// MIDI: drums on channel 10 (General MIDI notes), chops on channel 1 from C1 up (pads 1-16 in the Chop Shop Crate plugin)
function midiFile(bars){
  const PPQ=96,vlq=n=>{const b=[n&0x7f];while(n>>=7)b.unshift((n&0x7f)|0x80);return b},str=s=>[...s].map(c=>c.charCodeAt(0));
  const tick=i=>{const s=PPQ/4,sw=Math.round(s*swing);return i*s+(i%2?sw:0)};   // swing pushes the off-16ths late
  const track=(evs,name)=>{evs.sort((a,b)=>a.t-b.t||a.off-b.off);let last=0;const d=[0,0xff,0x03,...vlq(name.length),...str(name)];
    for(const e of evs){d.push(...vlq(e.t-last),...e.b);last=e.t}d.push(0,0xff,0x2f,0);return [...str('MTrk'),...u32(d.length),...d]};
  const u32=n=>[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];
  const us=Math.round(6e7/bpm),tempo=[0,0xff,0x51,3,(us>>16)&255,(us>>8)&255,us&255];
  const drums=[],chops=[];let ci=0;
  for(const r of rows){if(r.mute)continue;const note=r.kind==='drum'?(GM[r.id]||36):36+(ci++),ch=r.kind==='drum'?9:0,vel=Math.max(1,Math.min(127,Math.round(r.vol*127)));
    for(let bar=0;bar<bars;bar++)for(let s=0;s<STEPS;s++)if(r.steps[s]){const t=bar*PPQ*4+tick(s),ev=r.kind==='drum'?drums:chops;ev.push({t,off:0,b:[0x90|ch,note,vel]},{t:t+PPQ/4-4,off:1,b:[0x80|ch,note,0]})}}
  const head=[...str('MThd'),0,0,0,6,0,1,0,3,(PPQ>>8)&255,PPQ&255];
  const t0=[...str('MTrk'),...u32(tempo.length+4),...tempo,0,0xff,0x2f,0];
  return new Uint8Array([...head,...t0,...track(drums,'Drums'),...track(chops,'Chops')]);
}
$('#midiBtn').addEventListener('click',()=>{if(!rows.some(r=>r.steps.some(Boolean))){toast('Add some notes first');return}
  download(new Blob([midiFile(+$('#bars').value)],{type:'audio/midi'}),`${beatFile()}-${bpm}bpm.mid`);toast('MIDI exported. Chops start at C1, like the pads in the Chop Shop Crate plugin.')});

// ---------- save / load beats ----------
const snapshot=()=>{const pattern={},vols={};for(const r of rows){if(r.steps.some(Boolean))pattern[r.id]=toStr(r.steps);vols[r.id]=Math.round(r.vol*100)/100}return{bpm,swing:Math.round(swing*100)/100,kit:kitId,drums:drumKit,pattern,vols}};
$('#saveForm').addEventListener('submit',async e=>{e.preventDefault();const m=$('#saveMsg');if(!state.me){needSignIn(m);return}
  if(!await ensureProfile()){m.textContent=state.banned?'Your account has been suspended from posting.':'Pick a username first.';return}
  const name=$('#beatName').value.trim().slice(0,60);if(!name){m.textContent='Name your beat first.';return}
  const s=snapshot();if(!Object.keys(s.pattern).length){m.textContent='Add some steps first.';return}
  try{await addDoc(collection(db,'beats'),{name,...s,by:state.uid,byName:(state.me.displayName||'').slice(0,60),at:serverTimestamp()});m.textContent='';toast('Beat saved')}
  catch(err){console.error(err);m.textContent='Couldn’t save ('+(err?.code||'error')+').'}});
async function loadBeat(b){stop();bpm=+b.bpm||90;swing=+b.swing||0;const pat=b.pattern||{};setDrumKit(KIT[b.drums]?b.drums:DEFAULT_KIT,{render:false});renderDrumKits();
  if(b.kit&&kitKnown(b.kit))await loadKit(b.kit,pat);else{rows=rows.filter(r=>r.kind==='drum');kitId='';$('#kit').value='';if(b.kit)toast('That beat’s kit was deleted — loading drums only')}
  for(const r of rows){if(r.kind==='drum')r.steps=fromStr(pat[r.id]);if(b.vols&&b.vols[r.id]!=null)r.vol=+b.vols[r.id]}
  $('#beatName').value=String(b.name||'').slice(0,60);syncControls();renderGrid();scrollTo({top:0,behavior:'smooth'});toast('Beat loaded')}
function renderBeats(){if(!fbOk)return;const q=$('#beatQ').value.toLowerCase().trim();
  const list=beats.filter(b=>!q||String(b.name).toLowerCase().includes(q));
  $('#beatList').innerHTML=list.length?list.map(b=>{const kit={name:kitLabel(b.kit)},dk=KIT[b.drums]||KIT[DEFAULT_KIT];return `<article class="beat"><div><h3>${esc(b.name)}</h3><div class="note">${esc(b.bpm)} BPM · ${esc(dk.name)} drums${kit.name?' + '+esc(kit.name):''} · ${byline(b.by,b.byName)} · ${new Date(ms(b.at)).toLocaleDateString()}</div></div><div class="row"><button class="btn sm" data-load="${esc(b.id)}">Load</button>${saveBtn('beat',b.id,b.name,`${b.bpm} BPM pattern`)}${commentBtn('beat',b.id)}${reportBtn('beat',b.id,b.by,b.name)}${canDelete(b.by)?`<button class="btn alt sm danger" data-bdel="${esc(b.id)}">Delete</button>`:''}</div>${threadHTML('beat',b.id,b.by)}</article>`}).join(''):`<div class="empty">${beats.length?'No beats match.':'No saved beats yet — make one and save it.'}</div>`}
$('#beatQ').addEventListener('input',renderBeats);
$('#beatList').addEventListener('click',async e=>{const l=e.target.closest('[data-load]'),d=e.target.closest('[data-bdel]');
  if(l){const b=beats.find(x=>x.id===l.dataset.load);if(b)loadBeat(b)}
  if(d){const b=beats.find(x=>x.id===d.dataset.bdel);if(b)await deleteBeat(b)}});

// ---------- boot ----------
initRows();renderDrumKits();loadPreset('Boom bap');$('#preset').value='Boom bap';renderKitSelect();
$('#kitMsg').textContent='Pick a starter kit or a library kit to add chop rows.';
const wantKit=new URLSearchParams(location.search).get('kit');let kitTried=false;
const wantBeat=new URLSearchParams(location.search).get('beat');let beatTried=false,beatsLoaded=false,packsLoaded=false;
function tryWantKit(){if(wantKit&&!kitTried&&kitKnown(wantKit)){kitTried=true;loadKit(wantKit)}}
let startersDone=false;
starterKits().then(k=>{starters=k;renderKitSelect();renderBeats();tryWantKit();if(!fbOk)$('#kit').disabled=false}).catch(e=>console.warn('Starter kits unavailable',e)).finally(()=>{startersDone=true;tryBeat()});
function tryBeat(){if(!wantBeat||beatTried||!beatsLoaded||!packsLoaded||!startersDone)return;const b=beats.find(x=>x.id===wantBeat);beatTried=true;if(b)loadBeat(b);else toast('That beat was deleted')}
onUser(()=>renderBeats());
onProfiles(renderBeats);onComments(renderBeats);
if(!fbOk){$('#beatList').innerHTML='<div class="empty">Firebase isn’t configured yet.</div>';$('#kit').disabled=true}
else{
  sub(query(collection(db,'packs'),orderBy('at','desc'),limit(300)),v=>{packs=v;packsLoaded=true;renderKitSelect();renderBeats();tryBeat();tryWantKit()},null,'library');
  sub(query(collection(db,'beats'),orderBy('at','desc'),limit(200)),v=>{beats=v;renderBeats();beatsLoaded=true;tryBeat()},$('#beatList'),'beats');
}
