// Shared helpers used on every page.
export const $=s=>document.querySelector(s);
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const safeUrl=u=>/^https:\/\//i.test(String(u||''))?String(u):'';
export const toast=t=>{const e=$('#toast');if(!e)return;e.textContent=t;e.classList.add('on');clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove('on'),2200)};
export const copy=async t=>{try{await navigator.clipboard.writeText(t);toast('Copied')}catch{toast('Select the text and copy it manually')}};
export const PADC=['#e2621b','#e8a628','#c84a17','#9aa33e','#f1e6cf','#d9822b','#c9a27a','#e5c062'];
export const flash=el=>{if(!el)return;el.classList.add('hit');setTimeout(()=>el.classList.remove('hit'),120)};
export const ms=v=>v&&v.toMillis?v.toMillis():(+v||Date.now());
// Two-click confirm for destructive buttons. Returns true on the second click.
export const confirmClick=(btn,label='Delete')=>{if(btn.dataset.sure==='1')return true;btn.dataset.sure='1';btn.textContent='Confirm';setTimeout(()=>{btn.dataset.sure='';btn.textContent=label},3000);return false};
export const download=(blob,name)=>{const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000)};
