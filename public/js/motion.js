// Motion layer: scroll reveals, wordmark drop-in, letter waves.
// Off for prefers-reduced-motion, and when the tape effects are switched off (PLAY ▶ toggle).
const root=document.documentElement;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let off=false;try{off=localStorage.getItem('vhs-off')==='1'}catch{}

// split text into per-letter spans (keeps <br> and spaces, keeps an accessible label)
function split(el){
  if(!el||el.dataset.split)return;el.dataset.split='1';
  const orig=el.innerHTML;
  const label=(el.innerText||el.textContent).replace(/\s+/g,' ').trim();el.setAttribute('aria-label',label);
  let i=0;const walk=n=>{[...n.childNodes].forEach(c=>{
    if(c.nodeType===3){
      // letters of one word stay together in a no-wrap box, so a line can never break mid-word
      const f=document.createDocumentFragment();
      for(const part of c.textContent.split(/(\s+)/)){
        if(!part)continue;if(/^\s+$/.test(part)){f.appendChild(document.createTextNode(part));continue}
        const w=document.createElement('span');w.className='w';w.setAttribute('aria-hidden','true');
        for(const ch of part){const s=document.createElement('span');s.className='ch';s.style.setProperty('--i',i++);s.textContent=ch;w.appendChild(s)}
        f.appendChild(w);
      }
      c.replaceWith(f);
    }
    else if(c.nodeType===1&&c.tagName!=='BR')walk(c);
  })};walk(el);
  return {orig,count:i};
}

if(!reduce){
  // the drop-in runs on per-letter boxes; afterwards the title goes back to plain text so the font's
  // kerning and the layered shadow render properly (letter boxes let shadows overlap the next letter)
  const mega=document.querySelector('.mega'),r=split(mega);
  if(r)setTimeout(()=>{mega.innerHTML=r.orig;mega.classList.add('settled');fitTitle()},r.count*45+120+950);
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

// Keep the hero title on its three lines at any width and with any font: start from the CSS size,
// then shrink just enough if the widest line is wider than the column (runs once the web font loads).
function fitTitle(){
  const el=document.querySelector('.mega');if(!el)return;
  el.style.fontSize='';
  const over=el.scrollWidth-el.clientWidth;
  if(over>1){const px=parseFloat(getComputedStyle(el).fontSize);el.style.fontSize=Math.floor(px*el.clientWidth/el.scrollWidth*0.98)+'px'}
}
fitTitle();
document.fonts?.ready.then(fitTitle);
let fitT=0;addEventListener('resize',()=>{clearTimeout(fitT);fitT=setTimeout(fitTitle,120)});
