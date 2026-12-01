// VHS layer: on-screen display (PLAY / channel / tape counter), tracking transitions between pages,
// occasional title glitch, and an effects on/off toggle (the OSD itself). Respects reduced motion.
const root=document.documentElement;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let off=false;try{off=localStorage.getItem('vhs-off')==='1'}catch{}
const apply=()=>{root.classList.toggle('vhs-off',off);document.querySelectorAll('.osd-play').forEach(b=>{b.textContent=off?'❚❚ PAUSE':'PLAY ▶';b.setAttribute('aria-pressed',String(!off));b.title=off?'Turn tape effects on':'Turn tape effects off'});
  document.querySelectorAll('.fxtoggle').forEach(b=>{b.textContent='Tape effects: '+(off?'off':'on');b.setAttribute('aria-pressed',String(!off))})};
const toggle=()=>{off=!off;try{localStorage.setItem('vhs-off',off?'1':'0')}catch{};apply()};
document.querySelectorAll('.fxtoggle').forEach(b=>b.addEventListener('click',toggle));

// overlays
for(const c of ['vhs-scan','vhs-noise','vhs-track']){const d=document.createElement('div');d.className=c;d.setAttribute('aria-hidden','true');document.body.appendChild(d)}

// OSD on the home page only (tool pages get straight to the tool)
const head=document.querySelector('.hero');
if(head){
  const ch=document.body.dataset.ch||'01',tape=document.body.dataset.tape||'';
  const o=document.createElement('div');o.className='osd';
  o.innerHTML=`<button class="osd-play" type="button" aria-pressed="true">PLAY ▶</button><span class="osd-ch" aria-hidden="true">CH ${ch}${tape?' · '+tape:''}</span><span class="osd-tc" aria-hidden="true">SP 0:00:00</span>`;
  head.appendChild(o);
  o.querySelector('.osd-play').addEventListener('click',toggle);
  const tc=o.querySelector('.osd-tc');let start=performance.now();
  try{const s=+sessionStorage.getItem('vhs-t0');if(s)start=performance.now()-(Date.now()-s);else sessionStorage.setItem('vhs-t0',String(Date.now()))}catch{}
  const pad=n=>String(n).padStart(2,'0');
  setInterval(()=>{if(off)return;const t=Math.floor((performance.now()-start)/1000);tc.textContent=`SP ${Math.floor(t/3600)}:${pad(Math.floor(t/60)%60)}:${pad(t%60)}`},500);
}
apply();

// title glitch every so often
const h1=document.querySelector('.pagehead h1');
if(h1&&!reduce){h1.dataset.text=h1.textContent;setTimeout(()=>{if(!off&&!document.hidden){h1.classList.add('glitch');setTimeout(()=>h1.classList.remove('glitch'),420)}},900)}

// tracking wipe when moving between pages
if(!reduce){
  root.classList.add('vhs-enter');setTimeout(()=>root.classList.remove('vhs-enter'),650);
  addEventListener('pageshow',e=>{if(e.persisted)root.classList.remove('vhs-leave')});
}
