// Shared helpers used on every page.
export const $=s=>document.querySelector(s);
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const safeUrl=u=>/^https:\/\//i.test(String(u||''))?String(u):'';
export const toast=t=>{const e=$('#toast');if(!e)return;e.textContent=t;e.classList.add('on');clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove('on'),2200)};
export const copy=async t=>{try{await navigator.clipboard.writeText(t);toast('Copied')}catch{toast('Select the text and copy it manually')}};
export const PADC=['#e2621b','#e8a628','#c84a17','#9aa33e','#f1e6cf','#d9822b','#c9a27a','#e5c062'];
export const flash=el=>{if(!el)return;el.classList.add('hit');setTimeout(()=>el.classList.remove('hit'),120)};
export const ms=v=>v&&v.toMillis?v.toMillis():(+v||Date.now());
export const download=(blob,name)=>{const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000)};
// Accessible confirm/alert dialog. confirmDialog(text,{ok:'Delete'}) → Promise<boolean>
let dlg=null;
const ensureDlg=()=>{if(dlg)return dlg;dlg=document.createElement('div');dlg.className='modal';dlg.hidden=true;dlg.innerHTML='<div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="mTitle"><h2 class="h2s" id="mTitle"></h2><div class="modal-body"></div><div class="row modal-actions"><button class="btn alt" type="button" data-m="no">Cancel</button><button class="btn" type="button" data-m="yes">OK</button></div></div>';document.body.appendChild(dlg);return dlg};
export const modal=({title,body='',ok='OK',cancel='Cancel',danger=false,setup})=>new Promise(res=>{const d=ensureDlg();d.querySelector('#mTitle').textContent=title;const b=d.querySelector('.modal-body');if(typeof body==='string'){b.innerHTML='';const p=document.createElement('p');p.textContent=body;b.appendChild(p)}else{b.innerHTML='';b.appendChild(body)}
 const y=d.querySelector('[data-m=yes]'),n=d.querySelector('[data-m=no]');y.textContent=ok;y.classList.toggle('danger',danger);n.textContent=cancel;n.hidden=!cancel;d.hidden=false;const prev=document.activeElement;
 const done=v=>{d.hidden=true;y.onclick=n.onclick=null;d.onkeydown=null;d.onclick=null;prev&&prev.focus&&prev.focus();res(v)};
 y.onclick=async()=>{if(setup&&setup.validate){const ok=await setup.validate();if(!ok)return}done(true)};n.onclick=()=>done(false);d.onclick=e=>{if(e.target===d)done(false)};d.onkeydown=e=>{if(e.key==='Escape')done(false)};
 setup&&setup.init&&setup.init(b);(b.querySelector('input')||y).focus()});
export const confirmDialog=(title,body,ok='Delete')=>modal({title,body,ok,danger:true});
