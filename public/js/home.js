import { $ } from './core.js';
import './fb.js';

/* ---------- hero waveform ---------- */
const hs=$('#heroSvg');
const drawHero=()=>{const W=hs.clientWidth,H=hs.clientHeight;if(!W)return;
 let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
 const n=Math.floor(W/5),slices=8,mid=H*.5;let bars='',regs='';
 for(let s=0;s<slices;s++){const x=s*W/slices;regs+=`<rect x="${x+2}" y="14" width="${W/slices-4}" height="${H-28}" rx="8" fill="${s%2?'rgba(59,36,22,.16)':'rgba(255,247,232,.10)'}"/><text x="${x+10}" y="38" font-family="Shrikhand" font-size="${W<520?14:18}" fill="#fff7e8">${s+1}</text>`}
 for(let i=0;i<n;i++){const t=i/n,beat=Math.pow(1-((t*slices)%1),3);const a=(0.18+0.62*beat*(0.6+0.4*rnd()))*(H*.36)*(0.55+0.45*rnd());bars+=`<rect x="${i*5}" y="${mid-a}" width="3" height="${a*2}" rx="1.5" fill="#fff7e8"/>`}
 hs.innerHTML=regs+bars;};
const heroRO=new ResizeObserver(drawHero);heroRO.observe(hs);

