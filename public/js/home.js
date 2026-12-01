// Home hero: a sliced waveform whose 8 slices are playable drum pads (click, tap or keys 1–8).
import { $ } from './core.js?v=20261201l';
import './profiles.js?v=20261201l';

const hs=$('#heroSvg');
const SOUNDS=['Kick','Hat','Snare','Hat','Kick','Clap','O-hat','Rim'];
const draw=()=>{const W=hs.clientWidth,H=hs.clientHeight;if(!W)return;
  let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  const n=Math.floor(W/5),slices=8,mid=H*.5,sw=W/slices;let regs='',bars='';
  for(let s=0;s<slices;s++){const x=s*sw;
    regs+=`<g class="hpad" data-i="${s}" role="button" tabindex="0" aria-label="Play ${SOUNDS[s]}"><rect x="${x+2}" y="14" width="${sw-4}" height="${H-28}" rx="8" fill="${s%2?'rgba(59,36,22,.16)':'rgba(255,247,232,.10)'}"/><rect class="flashr" x="${x+2}" y="14" width="${sw-4}" height="${H-28}" rx="8"/><text x="${x+10}" y="40" font-family="VT323,monospace" font-size="${W<520?18:24}" fill="#fff7e8">${s+1}</text>${W>=640?`<text x="${x+10}" y="${H-24}" font-family="VT323,monospace" font-size="16" fill="#fff7e8" opacity=".8">${SOUNDS[s].toUpperCase()}</text>`:''}</g>`}
  for(let i=0;i<n;i++){const t=i/n,beat=Math.pow(1-((t*slices)%1),3);const a=(0.18+0.62*beat*(0.6+0.4*rnd()))*(H*.36)*(0.55+0.45*rnd());bars+=`<rect x="${i*5}" y="${mid-a}" width="3" height="${a*2}" rx="1.5" fill="#fff7e8" pointer-events="none"/>`}
  hs.innerHTML=regs+bars+`<rect class="hph" x="-4" y="8" width="3" height="${H-16}" rx="1.5"/>`;};
const ro=new ResizeObserver(draw);ro.observe(hs);

// tiny drum synth
let AC=null;const ac=()=>AC||(AC=new (window.AudioContext||window.webkitAudioContext)());
let nb=null;const noise=c=>{if(nb)return nb;nb=c.createBuffer(1,c.sampleRate,c.sampleRate);const d=nb.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;return nb};
const env=(c,t,peak,dec)=>{const g=c.createGain();g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(peak,t+.003);g.gain.exponentialRampToValueAtTime(.0001,t+dec);g.connect(c.destination);return g};
const nz=(c,t,v,type,f,dec)=>{const s=c.createBufferSource();s.buffer=noise(c);const b=c.createBiquadFilter();b.type=type;b.frequency.value=f;s.connect(b).connect(env(c,t,v,dec));s.start(t);s.stop(t+dec+.05)};
const tone=(c,t,v,f0,f1,dec,type='sine')=>{const o=c.createOscillator();o.type=type;o.frequency.setValueAtTime(f0,t);o.frequency.exponentialRampToValueAtTime(f1,t+dec*.4);o.connect(env(c,t,v,dec));o.start(t);o.stop(t+dec+.05)};
const V=[c=>tone(c,c.currentTime,.9,150,42,.45),c=>nz(c,c.currentTime,.35,'highpass',7600,.05),c=>{nz(c,c.currentTime,.6,'highpass',1300,.2);tone(c,c.currentTime,.4,200,150,.1,'triangle')},c=>nz(c,c.currentTime,.3,'highpass',8200,.04),
  c=>tone(c,c.currentTime,.9,140,40,.5),c=>{for(const d of [0,.011,.023])nz(c,c.currentTime+d,.5,'bandpass',1450,d===.023?.2:.03)},c=>nz(c,c.currentTime,.3,'highpass',7200,.32),c=>tone(c,c.currentTime,.5,900,600,.06,'square')];
const leds=document.querySelectorAll('.leds i');
const hit=i=>{const c=ac();c.resume&&c.resume();V[i](c);const l=leds[i%4];if(l){l.classList.add('on');clearTimeout(l._t);l._t=setTimeout(()=>l.classList.remove('on'),140)}const g=hs.querySelector(`.hpad[data-i="${i}"]`);if(g){g.classList.remove('on');void g.getBBox();g.classList.add('on')}};
hs.addEventListener('pointerdown',e=>{const g=e.target.closest('.hpad');if(g){e.preventDefault();hit(+g.dataset.i)}});
hs.addEventListener('keydown',e=>{const g=e.target.closest('.hpad');if(g&&(e.key==='Enter'||e.key===' ')){e.preventDefault();hit(+g.dataset.i)}});
addEventListener('keydown',e=>{if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||e.metaKey||e.ctrlKey)return;const i='12345678'.indexOf(e.key);if(i>=0)hit(i)});

// silent demo: a playhead sweeps the 8 slices at 90 BPM (one slice per beat), lights blink in time.
{
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fx=()=>!document.documentElement.classList.contains('vhs-off');
  const deck=document.querySelector('.deck');let hover=false,last=-1,t0=performance.now();
  if(deck){deck.addEventListener('pointerenter',()=>hover=true);deck.addEventListener('pointerleave',()=>{hover=false;t0=performance.now()})}
  const beat=60/90*1000;
  const loop=now=>{
    const ph=hs.querySelector('.hph');
    if(ph&&!reduce&&fx()&&!hover&&!document.hidden){
      const W=hs.clientWidth,pos=((now-t0)/(beat*8))%1,slice=Math.floor(pos*8);
      ph.setAttribute('x',String(pos*W-1.5));ph.style.opacity='1';
      if(slice!==last){last=slice;hs.querySelectorAll('.hpad.cur').forEach(g=>g.classList.remove('cur'));const g=hs.querySelector(`.hpad[data-i="${slice}"]`);g&&g.classList.add('cur');
        const l=leds[slice%4];if(l){l.classList.add('on');clearTimeout(l._t);l._t=setTimeout(()=>l.classList.remove('on'),160)}}
    }else if(ph){ph.style.opacity='0';hs.querySelectorAll('.hpad.cur').forEach(g=>g.classList.remove('cur'));last=-1}
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

// ---------- getting started + weekly challenge ----------
import { STEPS, done, hidden, hide } from './progress.js?v=20261201l';
import { db, fbOk, doc, getDoc } from './fb.js?v=20261201l';
import { weekStart } from './votes.js?v=20261201l';
function renderSteps(){
  const box=document.getElementById('getStarted');if(!box)return;
  const d=done(),n=STEPS.filter(([k])=>d[k]).length;
  if(hidden()||n===STEPS.length){box.hidden=true;return}
  box.hidden=false;
  box.innerHTML=`<div class="row" style="justify-content:space-between"><h2 class="h2s" style="margin:0">Getting started</h2><span class="note">${n} of ${STEPS.length} done</span></div>
    <div class="gsbar"><i style="width:${Math.round(n/STEPS.length*100)}%"></i></div>
    <ol class="gslist">${STEPS.map(([k,t,href,sub])=>`<li class="${d[k]?'done':''}"><a href="${href}"><span class="gscheck" aria-hidden="true">${d[k]?'✓':''}</span><span><b>${t}</b><em>${sub}</em></span></a></li>`).join('')}</ol>
    <button class="btn ghost sm" type="button" id="gsHide">Hide this</button>`;
  document.getElementById('gsHide').onclick=()=>{hide(true);renderSteps()};
}
renderSteps();document.addEventListener('cs-step',renderSteps);
if(fbOk)getDoc(doc(db,'challenges','dg_'+weekStart().toISOString().slice(0,10))).then(s=>{if(s.exists()){const c=s.data();const t=document.getElementById('chalTitle');if(t)t.textContent=`Flip “${c.title}”${c.artist?' by '+c.artist:''}${c.year?' ('+c.year+')':''}`}}).catch(()=>{});

// ---------- featured picks (admins choose them; playable ones get a live player) ----------
import { collection, query, orderBy, limit, onSnapshot, state, onUser } from './fb.js?v=20261201l';
import { esc } from './core.js?v=20261201l';
import { FEAT_TYPES, featLink, playable, unfeature } from './featured.js?v=20261201l';
let feats = [];
function renderFeatured() {
  const box = document.getElementById('featured'); if (!box) return;
  box.hidden = !feats.length; if (!feats.length) return;
  document.getElementById('featGrid').innerHTML = feats.map(f => {
    const h = f.type === 'kit' || f.type === 'starter' ? 168 : 132;
    const player = playable(f.type) ? `<iframe src="embed.html?t=${encodeURIComponent(f.type)}&id=${encodeURIComponent(f.ref)}" height="${h}" loading="lazy" title="${esc(f.title)}"></iframe>` : '';
    return `<article class="featcard"><div class="row" style="justify-content:space-between"><span class="pill">${esc(FEAT_TYPES[f.type] || 'Pick')}</span>${state.admin ? `<button class="btn ghost sm" type="button" data-unfeat="${esc(f.id)}">Remove</button>` : ''}</div>
      <h3><a href="${esc(featLink(f))}">${esc(f.title)}</a></h3>${f.note ? `<p class="note">${esc(f.note)}</p>` : ''}${player}
      ${!player ? `<a class="btn alt sm" href="${esc(featLink(f))}">Take a look →</a>` : ''}</article>`;
  }).join('');
}
if (fbOk) {
  onSnapshot(query(collection(db, 'featured'), orderBy('at', 'desc'), limit(6)), s => { feats = s.docs.map(d => ({ id: d.id, ...d.data() })); renderFeatured(); }, e => console.warn('featured', e?.code));
  onUser(renderFeatured);
  document.getElementById('featGrid')?.addEventListener('click', e => { const b = e.target.closest('[data-unfeat]'); if (b) unfeature(b.dataset.unfeat); });
}
