// Motion layer: scroll reveals, wordmark drop-in, letter waves.
// Off for prefers-reduced-motion, and when the tape effects are switched off (PLAY ▶ toggle).
const root=document.documentElement;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let off=false;try{off=localStorage.getItem('vhs-off')==='1'}catch{}

// split text into per-letter spans (keeps <br> and spaces, keeps an accessible label)
function split(el){
  if(!el||el.dataset.split)return;el.dataset.split='1';
  const label=(el.innerText||el.textContent).replace(/\s+/g,' ').trim();el.setAttribute('aria-label',label);
  let i=0;const walk=n=>{[...n.childNodes].forEach(c=>{
    if(c.nodeType===3){const f=document.createDocumentFragment();for(const ch of c.textContent){if(/\s/.test(ch)){f.appendChild(document.createTextNode(ch));continue}const s=document.createElement('span');s.className='ch';s.style.setProperty('--i',i++);s.setAttribute('aria-hidden','true');s.textContent=ch;f.appendChild(s)}c.replaceWith(f)}
    else if(c.nodeType===1&&c.tagName!=='BR')walk(c);
  })};walk(el);
}

if(!reduce){
  split(document.querySelector('.mega'));
  document.querySelectorAll('footer .bye').forEach(split);
}

// scroll reveals on the home page only; tool pages show everything at once.
// Anything still hidden after 1.5 s is revealed anyway, so content never stays invisible.
if(!reduce&&!off&&'IntersectionObserver' in window&&document.querySelector('.hero')){
  const SEL=['.pagehead p','.side','.tracks li','.flowhead','.flowlist li','.steps li','.myth','.two > .card','.sub > h2','.sub > p','.nextup',
    '#findForm','.chartbar','.transport','.libhead','.autochop','.drop','#saveForm','.chartgrid .side','.hero .lede','.hero .ctas','.deck'].join(',');
  const els=[...document.querySelectorAll(SEL)];
  const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{rootMargin:'0px 0px -8% 0px',threshold:.08});
  els.forEach(el=>{
    const sib=el.parentElement?[...el.parentElement.children].filter(c=>els.includes(c)):[];const k=Math.max(0,sib.indexOf(el));
    el.style.setProperty('--d',`${Math.min(k,8)*70}ms`);el.classList.add('rv');io.observe(el);
  });
  setTimeout(()=>els.forEach(el=>{const r=el.getBoundingClientRect();if(r.top<innerHeight*1.5)el.classList.add('in')}),1500);
}
