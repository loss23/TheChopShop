import { commentBtn, threadHTML, onComments } from './comments.js?v=20261201g';
import { saveBtn } from './social.js?v=20261201g';
import { markStep } from './progress.js?v=20261201g';
import { takeHandoff } from './handoff.js?v=20261201g';
import { voteBtn, onVotes, counts, weekStart } from './votes.js?v=20261201g';
import { reportBtn } from './report.js?v=20261201g';
import { $, esc, toast, PADC, flash, ms, download } from './core.js?v=20261201g';
import { byline, onProfiles, ensureProfile } from './profiles.js?v=20261201g';
import { deleteKit } from './content.js?v=20261201g';
import { db, fbOk, state, onUser, sub, needSignIn, canDelete, collection, doc, setDoc, deleteDoc, query, orderBy, limit, serverTimestamp } from './fb.js?v=20261201g';
import { ac, playBuf, toB64, wav, zip, getChop, floatToPCM, SR, MAXS } from './audio.js?v=20261201g';

let packs=[];
/* ---------- chopper ---------- */
// State: cuts = sorted cut times (s); opts[i] = per-slice settings for slice i (cuts.length+1 slices).
const MAXSL=16,KEYS='1234567890qwerty';
let srcBuf=null,mono=null,cuts=[],opts=[],sel=0,view=[0,1],undoStack=[],mode='transient';
let nov=null,hopT=0.005;             // analysis
let voice=null;                                 // current preview {srcs,start,timeline,loop}
const defOpt=()=>({keep:true,rev:false,loop:false,gain:0});
const dur=()=>srcBuf?srcBuf.duration:1;
const bounds=()=>{const b=[0,...cuts,dur()];return b.slice(0,-1).map((a,i)=>[a,b[i+1]])};
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const fmtT=t=>{const m=Math.floor(t/60),s=t-m*60;return `${m}:${s.toFixed(3).padStart(6,'0')}`};

// ---- loading ----
const drop=$('#drop'),file=$('#file'),chopCard=drop.parentElement;
const pick=()=>file.click();
drop.addEventListener('click',pick);drop.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();pick()}});
$('#newFile').addEventListener('click',pick);
['dragover','dragenter'].forEach(t=>chopCard.addEventListener(t,e=>{e.preventDefault();drop.classList.add('on');chopCard.classList.add('dragging')}));
['dragleave','drop'].forEach(t=>chopCard.addEventListener(t,()=>{drop.classList.remove('on');chopCard.classList.remove('dragging')}));
chopCard.addEventListener('drop',e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f)load(f)});
file.addEventListener('change',()=>{if(file.files[0])load(file.files[0]);file.value=''});
async function load(f){
  stopVoice();$('#chopper').hidden=false;$('#fileInfo').textContent='Decoding…';$('#acInfo').textContent='';
  try{srcBuf=await ac().decodeAudioData(await f.arrayBuffer())}catch{$('#fileInfo').textContent='Couldn’t decode that file. Try WAV or MP3.';srcBuf=null;return}
  const L=srcBuf.length,C=srcBuf.numberOfChannels;mono=new Float32Array(L);
  for(let ch=0;ch<C;ch++){const d=srcBuf.getChannelData(ch);for(let i=0;i<L;i++)mono[i]+=d[i]/C}
  drop.hidden=true;$('#fileInfo').textContent=`${f.name.slice(0,48)} · ${srcBuf.duration.toFixed(2)} s · ${srcBuf.numberOfChannels===1?'mono':'stereo'}`;
  if(!$('#kName').value)$('#kName').value=f.name.replace(/\.[^.]+$/,'').slice(0,60);
  markStep('chop');
  view=[0,dur()];undoStack=[];analyze();
  const bpm=detectBPM();if(bpm){$('#gBpm').value=bpm;if(!$('#kBpm').value)$('#kBpm').value=String(Math.round(bpm))}
  ovBase=null;autoChop();
}

// ---- analysis: onset novelty (high-passed energy flux) ----
function analyze(){
  const sr=srcBuf.sampleRate,hop=Math.max(64,Math.round(sr*0.005));hopT=hop/sr;
  const n=Math.floor(mono.length/hop),le=new Float32Array(n);
  for(let k=0;k<n;k++){let e=0;const s=k*hop;for(let i=s+1;i<s+hop;i++){const d=mono[i]-mono[i-1];e+=d*d}le[k]=Math.log(1e-9+e/hop)}
  nov=new Float32Array(n);let mx=1e-9;
  for(let k=1;k<n;k++){nov[k]=Math.max(0,le[k]-le[k-1]);if(nov[k]>mx)mx=nov[k]}
  for(let k=0;k<n;k++)nov[k]/=mx;
  // near-silent frames can't hold an attack
  const loud=new Float32Array(n);let lmax=-1e9;for(let k=0;k<n;k++){let p=0;const s=k*hop;for(let i=s;i<s+hop;i+=4)p=Math.max(p,Math.abs(mono[i]));loud[k]=p;lmax=Math.max(lmax,p)}
  for(let k=0;k<n;k++)if(loud[k]<lmax*0.02)nov[k]=0;
}
function peaks(sens,minGap=0.05){
  const n=nov.length,W=25,delta=0.32*(1-sens/100)+0.015,gap=Math.round(minGap/hopT),out=[];
  let sum=0;const avg=new Float32Array(n);for(let k=0;k<n;k++){sum+=nov[k];if(k>=W)sum-=nov[k-W];avg[k]=sum/Math.min(k+1,W)}
  let last=-1e9;
  for(let k=1;k<n-1;k++){if(nov[k]>=nov[k-1]&&nov[k]>nov[k+1]&&nov[k]>avg[k]+delta&&nov[k]>0.04){if(k-last<gap){if(out.length&&nov[k]>out[out.length-1].s){out[out.length-1]={t:k*hopT,s:nov[k]};last=k}continue}out.push({t:k*hopT,s:nov[k]});last=k}}
  return out;
}
function detectBPM(){
  if(!nov||dur()<2)return 0;
  const n=Math.min(nov.length,Math.round(40/hopT)),m=nov.subarray(0,n);let mean=0;for(const v of m)mean+=v;mean/=n;
  const lo=Math.round(60/180/hopT),hi=Math.round(60/65/hopT);let best=0,bl=0;
  for(let l=lo;l<=hi;l++){let r=0;for(let k=0;k+l<n;k++)r+=(m[k]-mean)*(m[k+l]-mean);r/=(n-l);if(r>best){best=r;bl=l}}
  if(!bl)return 0;let bpm=60/(bl*hopT);while(bpm<78)bpm*=2;while(bpm>160)bpm/=2;return Math.round(bpm*10)/10;
}
const zcSnap=t=>{if(!$('#zc').checked||!mono)return t;const sr=srcBuf.sampleRate,c=Math.round(t*sr),R=Math.round(sr*0.003);let best=c,bd=1e9;for(let i=Math.max(1,c-R);i<Math.min(mono.length,c+R);i++){if((mono[i-1]<=0)!==(mono[i]<=0)&&Math.abs(i-c)<bd){bd=Math.abs(i-c);best=i}}return best/sr};
const sliceLevel=(a,b)=>{const sr=srcBuf.sampleRate,s=Math.floor(a*sr),e=Math.min(mono.length,Math.floor(b*sr));let p=0;for(let i=s;i<e;i+=2)p=Math.max(p,Math.abs(mono[i]));return p};

// ---- auto-chop ----
function setCuts(list,{keepUndo=true}={}){
  if(keepUndo)pushUndo();
  const d=dur();let c=[...new Set(list.map(t=>+zcSnap(t).toFixed(5)))].filter(t=>t>0.02&&t<d-0.02).sort((a,b)=>a-b);
  // silence before the first hit doesn't need its own slice: export trims it
  if(c.length&&sliceLevel(0,c[0])<0.003)c.shift();
  cuts=c.slice(0,MAXSL-1);
  opts=bounds().map(([a,b])=>({...defOpt(),keep:sliceLevel(a,b)>0.003}));
  sel=Math.max(0,opts.findIndex(o=>o.keep));render();
}
function autoChop(){
  if(!srcBuf)return;const d=dur();let list=[],info='';
  if(mode==='transient'){const max=+$('#maxS').value,p=peaks(+$('#sens').value);
    const cand=p.filter(x=>x.t>0.03&&x.t<d-0.03),lead=cand.length&&sliceLevel(0,cand[0].t-0.004)<0.003?cand[0]:null;
    const strongest=[...(lead?[lead]:[]),...cand.filter(x=>x!==lead).sort((a,b)=>b.s-a.s).slice(0,max-1)];
    list=strongest.map(x=>x.t-0.004);info=`${p.length} hits found`+(cand.length>max?` · kept the ${max} strongest`:'');}
  else if(mode==='grid'){const bpm=+$('#gBpm').value;if(!(bpm>=50&&bpm<=220)){$('#acInfo').textContent='Enter a BPM (or press Detect) for the beat grid.';return}
    const step=60/bpm*(+$('#gDiv').value),first=$('#gAlign').checked?((peaks(60)[0]||{t:0}).t-0.004):0;
    if(first>0.03)list.push(first);for(let t=Math.max(0,first)+step;t<d-0.03&&list.length<MAXSL-1;t+=step)list.push(t);
    info=`Grid at ${bpm} BPM`+(list.length>=MAXSL-1?' · stopped at 16 slices':'');}
  else if(mode==='equal'){const n=+$('#nSlices').value;for(let i=1;i<n;i++)list.push(d*i/n);info=`${n} equal slices`;}
  else if(mode==='silence'){const sr=srcBuf.sampleRate,hop=Math.round(sr*0.01),thr=Math.pow(10,+$('#thr').value/20),gapF=Math.round(+$('#gap').value/10);
    let quiet=0,starts=[];for(let k=0;k*hop<mono.length;k++){let p=0;const s=k*hop;for(let i=s;i<Math.min(mono.length,s+hop);i++)p=Math.max(p,Math.abs(mono[i]));if(p<thr)quiet++;else{if(quiet>=gapF&&k>0)starts.push({t:k*0.01-0.005,g:quiet});quiet=0}}
    if(starts.length>MAXSL-1)starts=starts.sort((a,b)=>b.g-a.g).slice(0,MAXSL-1);list=starts.map(x=>x.t);info=`${list.length+1} sounds found`;}
  setCuts(list);
  $('#acInfo').textContent=' · '+info+(opts.some(o=>!o.keep)?' · silent slices switched off':'');
}
document.querySelectorAll('.seg [data-mode]').forEach(b=>b.addEventListener('click',()=>{mode=b.dataset.mode;
  document.querySelectorAll('.seg [data-mode]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  document.querySelectorAll('.acset').forEach(s=>s.hidden=s.dataset.for!==mode);autoChop()}));
let acT=0;const autoSoon=()=>{clearTimeout(acT);acT=setTimeout(autoChop,180)};
$('#sens').addEventListener('input',e=>{$('#sensV').textContent=e.target.value;autoSoon()});
$('#thr').addEventListener('input',e=>{$('#thrV').textContent=e.target.value+' dB';autoSoon()});
['maxS','gDiv','gAlign','nSlices','gap'].forEach(id=>$('#'+id).addEventListener('change',autoChop));
$('#gBpm').addEventListener('change',autoChop);
$('#detect').addEventListener('click',()=>{const b=detectBPM();if(b){$('#gBpm').value=b;toast(`Detected about ${b} BPM`);autoChop()}else toast('Couldn’t find a steady tempo — type the BPM in')});

// ---- editing ----
function pushUndo(){undoStack.push(JSON.stringify({cuts,opts,sel}));if(undoStack.length>60)undoStack.shift()}
function undo(){const s=undoStack.pop();if(!s){toast('Nothing to undo');return}const o=JSON.parse(s);cuts=o.cuts;opts=o.opts;sel=o.sel;render()}
function addCut(t){if(cuts.length>=MAXSL-1){toast('16 slices max');return}t=zcSnap(t);if(t<0.02||t>dur()-0.02||cuts.some(c=>Math.abs(c-t)<0.01))return;
  pushUndo();const i=cuts.findIndex(c=>c>t),at=i<0?cuts.length:i;cuts.splice(at,0,t);opts.splice(at+1,0,{...opts[at]});sel=at+1;render()}
function removeCut(k){if(k<0||k>=cuts.length)return;pushUndo();cuts.splice(k,1);opts.splice(k+1,1);sel=Math.min(sel,opts.length-1);render()}
function splitSel(){const [a,b]=bounds()[sel];const inside=nov?peaks(70).filter(p=>p.t>a+0.03&&p.t<b-0.03).sort((x,y)=>y.s-x.s)[0]:null;addCut(inside?inside.t-0.004:(a+b)/2)}
function nudge(k,ms){if(k<0||k>=cuts.length)return;pushUndo();const lo=(cuts[k-1]??0)+0.01,hi=(cuts[k+1]??dur())-0.01;cuts[k]=clamp(cuts[k]+ms/1000,lo,hi);render()}
$('#undo').addEventListener('click',undo);
$('#clearCuts').addEventListener('click',()=>{if(cuts.length){pushUndo();cuts=[];opts=[defOpt()];sel=0;render()}});

// ---- playback ----
function sliceBuffer(i){
  const [a,b]=bounds()[i],o=opts[i],sr=srcBuf.sampleRate,s=Math.floor(a*sr),e=Math.min(srcBuf.length,Math.floor(Math.min(b,a+30)*sr)),n=Math.max(1,e-s);
  const out=ac().createBuffer(srcBuf.numberOfChannels,n,sr);
  for(let ch=0;ch<srcBuf.numberOfChannels;ch++){const src=srcBuf.getChannelData(ch).subarray(s,e),d=out.getChannelData(ch);if(o.rev){for(let j=0;j<n;j++)d[j]=src[n-1-j]}else d.set(src)}
  return out;
}
function stopVoice(){if(voice){voice.srcs.forEach(s=>{try{s.stop()}catch{}});voice=null}cancelAnimationFrame(raf);draw()}
function playSlice(i,{loop}={}){
  if(!srcBuf)return;stopVoice();const c=ac();c.resume&&c.resume();const o=opts[i],buf=sliceBuffer(i),g=c.createGain();g.gain.value=Math.pow(10,o.gain/20);g.connect(c.destination);
  const s=c.createBufferSource();s.buffer=buf;s.loop=loop??o.loop;s.connect(g);const t0=c.currentTime+0.01;s.start(t0);
  const [a,b]=bounds()[i];voice={srcs:[s],timeline:[{i,t0,d:buf.duration,a,b,rev:o.rev}],loop:s.loop};s.onended=()=>{if(voice&&voice.srcs[0]===s){voice=null;draw()}};
  flash($(`#pads .pad[data-i="${i}"]`));tick();
}
function playAll(){
  if(!srcBuf)return;stopVoice();const c=ac();c.resume&&c.resume();let t=c.currentTime+0.02;const srcs=[],timeline=[];
  bounds().forEach(([a,b],i)=>{const o=opts[i];if(!o.keep)return;const buf=sliceBuffer(i),g=c.createGain();g.gain.value=Math.pow(10,o.gain/20);g.connect(c.destination);const s=c.createBufferSource();s.buffer=buf;s.connect(g);s.start(t);srcs.push(s);timeline.push({i,t0:t,d:buf.duration,a,b,rev:o.rev});t+=buf.duration+0.12});
  if(!srcs.length){toast('All slices are switched off');return}
  voice={srcs,timeline,loop:false};srcs[srcs.length-1].onended=()=>{if(voice&&voice.srcs===srcs){voice=null;draw()}};tick();
}
$('#playAll').addEventListener('click',playAll);$('#stopAll').addEventListener('click',stopVoice);
let raf=0;const tick=()=>{draw();if(voice)raf=requestAnimationFrame(tick)};
const playheadT=()=>{if(!voice)return null;const now=ac().currentTime;for(const s of voice.timeline){let el=now-s.t0;if(el<0)continue;if(voice.loop)el%=s.d;if(el<=s.d)return {t:s.rev?s.b-el:s.a+el,i:s.i}}return null};

// ---- drawing ----
const wv=$('#wave'),wc=$('#waveC'),ov=$('#ov'),oc=$('#ovC');let base=null,baseKey='',ovBase=null,hoverCut=-1,hoverX=-1;
const tx=t=>(t-view[0])/(view[1]-view[0])*wv.clientWidth;
const xt=x=>view[0]+x/wv.clientWidth*(view[1]-view[0]);
function drawBase(W,H){
  const key=[W,H,view[0],view[1],cuts.join(),JSON.stringify(opts),sel,hoverCut].join('|');if(base&&baseKey===key)return base;baseKey=key;
  const dpr=devicePixelRatio||1;base=base||document.createElement('canvas');base.width=W*dpr;base.height=H*dpr;const g=base.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);
  g.fillStyle='#24150b';g.fillRect(0,0,W,H);const WH=H-18;
  bounds().forEach(([a,b],i)=>{const x0=tx(a),x1=tx(b);if(x1<0||x0>W)return;const o=opts[i];
    g.fillStyle=PADC[i%8]+(i===sel?'55':o.keep?'26':'0a');g.fillRect(x0,0,x1-x0,WH);
    if(!o.keep){g.save();g.beginPath();g.rect(x0,0,x1-x0,WH);g.clip();g.strokeStyle='rgba(255,255,255,.07)';for(let x=x0-WH;x<x1;x+=10){g.beginPath();g.moveTo(x,WH);g.lineTo(x+WH,0);g.stroke()}g.restore()}
    if(i===sel){g.strokeStyle=PADC[i%8];g.lineWidth=2;g.strokeRect(x0+1,1,x1-x0-2,WH-2)}});
  // waveform (min/max per pixel)
  const sr=srcBuf.sampleRate,spp=(view[1]-view[0])*sr/W,mid=WH/2;g.fillStyle='#f1e6cf';
  for(let x=0;x<W;x++){const s=Math.floor((view[0]*sr)+x*spp),e=Math.min(mono.length,Math.floor(s+Math.max(1,spp)));if(s>=mono.length)break;const st=Math.max(1,Math.floor((e-s)/256));let lo=0,hi=0;for(let i=s;i<e;i+=st){const v=mono[i];if(v<lo)lo=v;if(v>hi)hi=v}g.fillRect(x,mid-hi*mid*.95,1,Math.max(1,(hi-lo)*mid*.95))}
  // labels + markers
  g.font="22px VT323, monospace";bounds().forEach(([a,b],i)=>{const x=tx(a);if(x>-30&&x<W&&tx(b)-x>=(i>8?26:16)){g.fillStyle=opts[i].keep?'#e8a628':'#7a5a3e';g.fillText(String(i+1)+(opts[i].rev?' ◀':''),Math.max(4,x+6),20)}});
  cuts.forEach((c,k)=>{const x=tx(c);if(x<-8||x>W+8)return;const hot=k===hoverCut;g.fillStyle=hot?'#fff7e8':'#e8a628';g.fillRect(x-(hot?1.5:1),0,hot?3:2,WH);g.beginPath();g.moveTo(x-7,WH);g.lineTo(x+7,WH);g.lineTo(x,WH-11);g.fill()});
  // ruler
  g.fillStyle='#1a0f07';g.fillRect(0,WH,W,18);g.fillStyle='#c9a27a';g.font="15px VT323, monospace";
  const span=view[1]-view[0],steps=[.01,.05,.1,.25,.5,1,2,5,10,30,60];const step=steps.find(s=>span/s<W/70)||60;
  for(let t=Math.ceil(view[0]/step)*step;t<view[1];t+=step){const x=tx(t);g.fillRect(x,WH,1,4);g.fillText(step<1?t.toFixed(2):t.toFixed(0)+'s',x+3,H-3)}
  return base;
}
function draw(){
  if(!srcBuf||!wv.clientWidth)return;const W=wv.clientWidth,H=wv.clientHeight,dpr=devicePixelRatio||1;
  if(wc.width!==W*dpr||wc.height!==H*dpr){wc.width=W*dpr;wc.height=H*dpr}
  const g=wc.getContext('2d');g.setTransform(1,0,0,1,0,0);g.drawImage(drawBase(W,H),0,0);g.setTransform(dpr,0,0,dpr,0,0);
  const ph=playheadT();if(ph){const x=tx(ph.t);if(x>=0&&x<=W){g.fillStyle='#ff5a3d';g.fillRect(x-1,0,2,H-18)}}
  if(hoverX>=0&&hoverCut<0){g.fillStyle='rgba(255,247,232,.25)';g.fillRect(hoverX,0,1,H-18)}
  drawOverview(ph);
}
function drawOverview(ph){
  const W=ov.clientWidth,H=ov.clientHeight,dpr=devicePixelRatio||1;if(!W)return;
  if(!ovBase){ovBase=document.createElement('canvas');ovBase.width=W*dpr;ovBase.height=H*dpr;const g=ovBase.getContext('2d');g.scale(dpr,dpr);g.fillStyle='#1a0f07';g.fillRect(0,0,W,H);g.fillStyle='#8a6a4c';const spp=mono.length/W;for(let x=0;x<W;x++){const s=Math.floor(x*spp),e=Math.floor(s+spp),st=Math.max(1,Math.floor(spp/128));let p=0;for(let i=s;i<e;i+=st)p=Math.max(p,Math.abs(mono[i]));g.fillRect(x,H/2-p*H*.45,1,Math.max(1,p*H*.9))}}
  if(oc.width!==W*dpr){oc.width=W*dpr;oc.height=H*dpr}const g=oc.getContext('2d');g.setTransform(1,0,0,1,0,0);g.drawImage(ovBase,0,0);g.setTransform(dpr,0,0,dpr,0,0);
  g.fillStyle='#e8a628';cuts.forEach(c=>g.fillRect(c/dur()*W,0,1,H));
  const x0=view[0]/dur()*W,x1=view[1]/dur()*W;g.strokeStyle='#fff7e8';g.lineWidth=1.5;g.strokeRect(x0+.75,.75,Math.max(4,x1-x0)-1.5,H-1.5);g.fillStyle='rgba(255,247,232,.08)';g.fillRect(x0,0,x1-x0,H);
  if(ph){g.fillStyle='#ff5a3d';g.fillRect(ph.t/dur()*W,0,1.5,H)}
}
const waveRO=new ResizeObserver(()=>{ovBase=null;base=null;draw()});waveRO.observe(wv);

// ---- zoom / pan ----
function zoom(f,center){const d=dur();let span=clamp((view[1]-view[0])*f,Math.min(0.05,d),d);const c=center??(view[0]+view[1])/2,r=(c-view[0])/(view[1]-view[0]);let v0=c-span*r;v0=clamp(v0,0,d-span);view=[v0,v0+span];draw()}
const pan=dt=>{const span=view[1]-view[0];const v0=clamp(view[0]+dt,0,dur()-span);view=[v0,v0+span];draw()};
$('#zIn').addEventListener('click',()=>zoom(0.5));$('#zOut').addEventListener('click',()=>zoom(2));$('#zFit').addEventListener('click',()=>{view=[0,dur()];draw()});
wv.addEventListener('wheel',e=>{if(!srcBuf)return;if(e.ctrlKey||e.metaKey){e.preventDefault();const r=wv.getBoundingClientRect();zoom(e.deltaY>0?1.25:0.8,xt(e.clientX-r.left))}else if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)){e.preventDefault();pan((e.deltaX||e.deltaY)/wv.clientWidth*(view[1]-view[0]))}},{passive:false});
const ovMove=e=>{const r=ov.getBoundingClientRect(),t=(e.clientX-r.left)/r.width*dur(),span=view[1]-view[0],v0=clamp(t-span/2,0,dur()-span);view=[v0,v0+span];draw()};
ov.addEventListener('pointerdown',e=>{if(!srcBuf)return;ov.setPointerCapture(e.pointerId);ovMove(e);ov.onpointermove=ovMove;ov.onpointerup=()=>{ov.onpointermove=null}});

// ---- waveform pointer editing ----
let drag=null;
const cutAt=x=>{let best=-1,bd=8;cuts.forEach((c,k)=>{const d=Math.abs(tx(c)-x);if(d<bd){bd=d;best=k}});return best};
const sliceAt=t=>{const i=cuts.findIndex(c=>c>t);return i<0?cuts.length:i};
wv.addEventListener('pointerdown',e=>{
  if(!srcBuf||e.button===2)return;const r=wv.getBoundingClientRect(),x=e.clientX-r.left,k=cutAt(x);wv.focus({preventScroll:true});
  if(k>=0){pushUndo();drag={k,y0:e.clientY,moved:false};wv.setPointerCapture(e.pointerId);return}
  sel=sliceAt(xt(x));playSlice(sel);render();
});
wv.addEventListener('pointermove',e=>{
  if(!srcBuf)return;const r=wv.getBoundingClientRect(),x=e.clientX-r.left;
  if(drag){const k=drag.k,lo=(cuts[k-1]??0)+0.01,hi=(cuts[k+1]??dur())-0.01;cuts[k]=clamp(xt(x),lo,hi);drag.moved=true;drag.off=Math.abs(e.clientY-r.top-r.height/2)>r.height/2+40;wv.classList.toggle('removing',drag.off);base=null;draw();return}
  const k=cutAt(x);if(k!==hoverCut){hoverCut=k;wv.style.cursor=k>=0?'ew-resize':'pointer'}hoverX=x;draw();
});
wv.addEventListener('pointerleave',()=>{hoverX=-1;if(!drag){hoverCut=-1}draw()});
wv.addEventListener('pointerup',()=>{if(!drag)return;const {k,off,moved}=drag;drag=null;wv.classList.remove('removing');
  if(off){undoStack.pop();removeCut(k);toast('Cut removed');return}
  if(!moved){undoStack.pop();return}cuts[k]=zcSnap(cuts[k]);render()});
wv.addEventListener('dblclick',e=>{if(!srcBuf)return;const r=wv.getBoundingClientRect(),x=e.clientX-r.left;if(cutAt(x)<0)addCut(xt(x))});
wv.addEventListener('contextmenu',e=>{if(!srcBuf)return;const r=wv.getBoundingClientRect(),k=cutAt(e.clientX-r.left);if(k>=0){e.preventDefault();removeCut(k)}});

// ---- pads + inspector ----
function renderPads(){
  const bs=bounds();
  $('#pads').innerHTML=bs.map(([a,b],i)=>{const o=opts[i];return `<button class="pad ${o.keep?'':'off'} ${i===sel?'sel':''}" data-i="${i}" style="background:${PADC[i%8]}" aria-label="Play slice ${i+1}" aria-pressed="${i===sel}">${i+1}${o.rev?' ◀':''}<small>${(b-a).toFixed(2)} s · ${KEYS[i]||''}</small><span class="x" data-x="${i}" role="button" aria-label="${o.keep?'Switch off':'Switch on'} slice ${i+1}" title="${o.keep?'Leave out of the kit':'Put back in the kit'}">${o.keep?'×':'+'}</span></button>`}).join('');
}
function renderInspector(){
  const bs=bounds(),[a,b]=bs[sel]||[0,0],o=opts[sel]||defOpt(),kept=opts.filter(x=>x.keep).length,long=b-a>MAXS;
  $('#insp').innerHTML=`<div class="itop"><h3>Slice ${sel+1} <span class="note">${fmtT(a)} → ${fmtT(b)} · ${(b-a).toFixed(2)} s${long?` · <b>trimmed to ${MAXS} s</b> when saved`:''}</span></h3><span class="note">${kept} of ${bs.length} slices go in the kit</span></div>
   <div class="row itools">
    <button class="btn sm" data-ia="play">▶ Play</button>
    <button class="btn sm ${o.loop?'':'alt'}" data-ia="loop" aria-pressed="${o.loop}">⟳ Loop</button>
    <button class="btn sm ${o.rev?'':'alt'}" data-ia="rev" aria-pressed="${o.rev}">◀ Reverse</button>
    <button class="btn sm ${o.keep?'alt':''}" data-ia="keep" aria-pressed="${!o.keep}">${o.keep?'Leave out':'Put back'}</button>
    <span class="sep"></span>
    <button class="btn alt sm" data-ia="nl" ${sel===0?'disabled':''} title="Move the start 10 ms earlier">◀ Start</button><button class="btn alt sm" data-ia="nr" ${sel===0?'disabled':''} title="Move the start 10 ms later">Start ▶</button>
    <button class="btn alt sm" data-ia="split" ${cuts.length>=MAXSL-1?'disabled':''}>Split</button>
    <button class="btn alt sm" data-ia="merge" ${sel===0?'disabled':''}>Merge with ${sel}</button>
    <span class="ctl gain"><label for="iGain">Gain <span>${o.gain>0?'+':''}${o.gain} dB</span></label><input id="iGain" type="range" min="-12" max="12" step="1" value="${o.gain}"></span>
   </div>`;
}
function render(){renderPads();renderInspector();base=null;draw()}
$('#pads').addEventListener('click',e=>{const x=e.target.closest('[data-x]');if(x){e.stopPropagation();const i=+x.dataset.x;pushUndo();opts[i].keep=!opts[i].keep;render();return}const p=e.target.closest('.pad');if(!p)return;sel=+p.dataset.i;playSlice(sel);render();ensureVisible()});
$('#insp').addEventListener('click',e=>{const b=e.target.closest('[data-ia]');if(!b)return;const o=opts[sel];
  switch(b.dataset.ia){case'play':playSlice(sel);break;case'loop':o.loop=!o.loop;o.loop?playSlice(sel):stopVoice();render();break;case'rev':pushUndo();o.rev=!o.rev;render();playSlice(sel);break;
    case'keep':pushUndo();o.keep=!o.keep;render();break;case'nl':nudge(sel-1,-10);break;case'nr':nudge(sel-1,10);break;case'split':splitSel();break;case'merge':removeCut(sel-1);break}});
$('#insp').addEventListener('input',e=>{if(e.target.id!=='iGain')return;opts[sel].gain=+e.target.value;e.target.previousElementSibling.querySelector('span').textContent=(opts[sel].gain>0?'+':'')+opts[sel].gain+' dB'});
const ensureVisible=()=>{const [a,b]=bounds()[sel];if(a<view[0]||b>view[1]){const span=view[1]-view[0];if(b-a>span){view=[a,Math.min(dur(),a+Math.max(b-a,span))]}else{const v0=clamp(a-(span-(b-a))/2,0,dur()-span);view=[v0,v0+span]}draw()}};
document.addEventListener('keydown',e=>{
  if(!srcBuf||$('#chopper').hidden||e.altKey||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||e.target.closest('.modal'))return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo();return}if(e.ctrlKey||e.metaKey)return;
  const k=e.key.toLowerCase(),i=KEYS.indexOf(k),n=cuts.length+1;
  if(i>=0&&i<n&&e.target.tagName!=='BUTTON'){sel=i;playSlice(i);render();return}
  if(k==='arrowright'){e.preventDefault();sel=Math.min(n-1,sel+1);render();ensureVisible();return}
  if(k==='arrowleft'){e.preventDefault();sel=Math.max(0,sel-1);render();ensureVisible();return}
  if(k===' '&&(e.target===wv||e.target===document.body)){e.preventDefault();voice?stopVoice():playSlice(sel);return}
  if(k==='s'){splitSel();return}if(k==='delete'||k==='backspace'){if(sel>0){e.preventDefault();removeCut(sel-1)}return}
  if(k==='r'){pushUndo();opts[sel].rev=!opts[sel].rev;render();playSlice(sel);return}
  if(k==='l'){opts[sel].loop=!opts[sel].loop;opts[sel].loop?playSlice(sel):stopVoice();render();return}
});

// ---- export: render one slice with its settings ----
async function renderSlice(i,{trim,norm}){
  const [a,b]=bounds()[i],o=opts[i],len=Math.max(1,Math.round(Math.min(b-a,MAXS+2)*SR));
  const oc2=new OfflineAudioContext(1,len,SR);const s=oc2.createBufferSource();s.buffer=srcBuf;s.connect(oc2.destination);s.start(0,a,len/SR);
  let f=(await oc2.startRendering()).getChannelData(0);
  if(o.rev)f=f.slice().reverse();
  if(trim){const th=0.004;let st=0,en=f.length;while(st<en&&Math.abs(f[st])<th)st++;while(en>st&&Math.abs(f[en-1])<th)en--;st=Math.max(0,st-Math.round(SR*0.003));en=Math.min(f.length,en+Math.round(SR*0.02));if(en-st>32)f=f.slice(st,en)}
  if(f.length>MAXS*SR)f=f.slice(0,MAXS*SR);
  let g=Math.pow(10,o.gain/20);if(norm){let p=0;for(const v of f)p=Math.max(p,Math.abs(v));if(p>1e-4)g*=0.89/p}
  f=f.slice();if(g!==1)for(let j=0;j<f.length;j++)f[j]*=g;
  const fi=Math.min(f.length,Math.round(SR*0.002)),fo=Math.min(f.length,Math.round(SR*0.008));
  for(let j=0;j<fi;j++)f[j]*=j/fi;for(let j=0;j<fo;j++)f[f.length-1-j]*=j/fo;
  return floatToPCM(f);
}

/* ---------- save kit ---------- */
$('#kitForm').addEventListener('submit',async e=>{e.preventDefault();const msg=$('#kMsg');
 if(!state.me){needSignIn(msg);return}
 if(!await ensureProfile()){msg.textContent=state.banned?'Your account has been suspended from posting.':'Pick a username first.';return}
 if(!srcBuf){msg.textContent='Load and slice a file first.';return}
 if(!$('#kOk').checked){msg.textContent='Confirm you have the right to share these sounds.';return}
 const name=$('#kName').value.trim();if(!name){msg.textContent='Give the kit a name.';return}
 const idx=opts.map((o,i)=>o.keep?i:-1).filter(i=>i>=0);if(!idx.length){msg.textContent='Switch on at least one slice.';return}const xo={trim:$('#xTrim').checked,norm:$('#xNorm').checked};stopVoice();
 $('#kSave').disabled=true;const id='k'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);const chops=[];let trimmed=0;
 try{const bs=bounds();for(let i=0;i<idx.length;i++){msg.textContent=`Saving chop ${i+1} of ${idx.length}…`;const [a,b]=bs[idx[i]];if(b-a>MAXS)trimmed++;const pcm=await renderSlice(idx[i],xo);const cid=`${id}-${i}`;
   await setDoc(doc(db,'chopaudio',cid),{b64:toB64(pcm),sr:SR,pack:id,by:state.uid});chops.push({id:cid,d:+(pcm.length/SR).toFixed(2)})}
  await setDoc(doc(db,'packs',id),{name,src:$('#kSrc').value.trim().slice(0,100),bpm:$('#kBpm').value.trim().slice(0,6),key:$('#kKey').value.trim().slice(0,12),rights:$('#kRights').value,tags:$('#kTags').value.split(',').map(t=>t.trim().toLowerCase()).filter(Boolean).slice(0,8),chops,by:state.uid,byName:(state.me.displayName||'').slice(0,60),at:serverTimestamp()});
  msg.textContent=`Saved ${chops.length} chops${trimmed?` (${trimmed} trimmed to ${MAXS} s)`:''}.`;toast('Kit saved to the library')}
 catch(err){console.error(err);msg.textContent=err?.code==='resource-exhausted'?'The database quota is used up for today — try again tomorrow.':'Couldn’t save the kit ('+(err?.code||'error')+').'}
 $('#kSave').disabled=false});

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
 <div class="packact"><span class="row">${voteBtn(p)}${commentBtn('kit',p.id)}${saveBtn('kit',p.id,p.name,`Kit · ${(p.chops||[]).length} chops`)}</span><span class="row"><a class="btn alt sm" href="beats.html?kit=${encodeURIComponent(p.id)}">Make a beat</a><button class="btn sm" data-dl="${esc(p.id)}" title="Download all chops as a .zip of WAVs">↓ .zip</button></span></div>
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
