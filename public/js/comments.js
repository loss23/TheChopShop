// Comment threads on kits and beats.
import { notify as sendNotif } from './notify.js?v=20261201i';
import { myName } from './social.js?v=20261201i';
// Hosts render commentBtn(type,id,owner) next to an item and threadHTML(type,id,owner) inside it,
// and re-render on onComments(). Open threads and unsent drafts survive re-renders.
import { esc, toast, ms, confirmDialog } from './core.js?v=20261201i';
import { db, fbOk, state, onUser, signIn, collection, doc, addDoc, deleteDoc, onSnapshot, query, orderBy, limit, serverTimestamp } from './fb.js?v=20261201i';
import { byline, ensureProfile } from './profiles.js?v=20261201i';

export let comments=[];let loaded=false;const subs=new Set();
export const onComments=cb=>{subs.add(cb);if(loaded)cb()};
const notify=()=>subs.forEach(f=>{try{f()}catch(e){console.error(e)}});
const open=new Set(),drafts=new Map();let focusKey=null,caret=0;
const key=(type,id)=>`${type}:${id}`;
const MAX=500;

export const countFor=(type,id)=>comments.reduce((n,c)=>n+(c.type===type&&c.targetId===id),0);
const ago=v=>{const s=Math.max(0,(Date.now()-ms(v))/1000);if(s<60)return 'just now';if(s<3600)return Math.floor(s/60)+'m ago';if(s<86400)return Math.floor(s/3600)+'h ago';if(s<604800)return Math.floor(s/86400)+'d ago';return new Date(ms(v)).toLocaleDateString()};

export function commentBtn(type,id){
  if(!fbOk)return '';const k=key(type,id),n=countFor(type,id),on=open.has(k);
  return `<button type="button" class="btn sm ${on?'':'alt'} cmtbtn" data-cmt="${esc(k)}" aria-expanded="${on}" title="${on?'Hide':'Show'} comments">Comments ${n}</button>`;
}
export function threadHTML(type,id,owner){
  const k=key(type,id);if(!open.has(k))return '';
  const list=comments.filter(c=>c.type===type&&c.targetId===id).sort((a,b)=>ms(a.at)-ms(b.at));
  const canDel=c=>!!state.uid&&(c.by===state.uid||state.admin||owner===state.uid);
  return `<div class="cthread" data-thread="${esc(k)}">
    ${list.length?`<ul class="clist">${list.map(c=>`<li><div class="chead">${byline(c.by,c.byName)}<span class="note">${ago(c.at)}</span>${canDel(c)?`<button type="button" class="cdel" data-cdel="${esc(c.id)}" aria-label="Delete comment" title="Delete comment">×</button>`:''}</div><p class="ctext">${esc(c.text)}</p></li>`).join('')}</ul>`:'<p class="note cempty">No comments yet. Say what you’d flip it into.</p>'}
    ${state.me?`<form class="cform" data-cform="${esc(k)}" data-owner="${esc(owner||'')}"><textarea data-cin="${esc(k)}" maxlength="${MAX}" rows="1" placeholder="Add a comment…" aria-label="Add a comment"></textarea><button class="btn sm" type="submit">Post</button></form>`
      :`<p class="note"><button type="button" class="linkbtn" data-csignin>Sign in</button> to comment.</p>`}
  </div>`;
}

// keep drafts + focus across host re-renders
new MutationObserver(()=>{
  document.querySelectorAll('textarea[data-cin]:not([data-ready])').forEach(t=>{
    t.dataset.ready='1';const k=t.dataset.cin;if(drafts.has(k))t.value=drafts.get(k);grow(t);
    if(focusKey===k){t.focus();try{t.setSelectionRange(caret,caret)}catch{}}
  });
}).observe(document.documentElement,{childList:true,subtree:true});
const grow=t=>{t.style.height='auto';t.style.height=Math.min(160,t.scrollHeight)+'px'};
document.addEventListener('input',e=>{const t=e.target.closest&&e.target.closest('textarea[data-cin]');if(!t)return;drafts.set(t.dataset.cin,t.value);caret=t.selectionStart;grow(t)});
document.addEventListener('focusin',e=>{const t=e.target.closest&&e.target.closest('textarea[data-cin]');if(t){focusKey=t.dataset.cin}});
document.addEventListener('focusout',e=>{const t=e.target.closest&&e.target.closest('textarea[data-cin]');if(t){caret=t.selectionStart;setTimeout(()=>{if(!document.activeElement||!document.activeElement.matches('textarea[data-cin]'))focusKey=null},0)}});
document.addEventListener('keydown',e=>{const t=e.target.closest&&e.target.closest('textarea[data-cin]');if(t&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();t.form.requestSubmit()}});

document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-cmt]');
  if(b){e.preventDefault();e.stopPropagation();const k=b.dataset.cmt;open.has(k)?open.delete(k):open.add(k);if(open.has(k))focusKey=state.me?k:null;notify();return}
  if(e.target.closest('[data-csignin]')){signIn();return}
  const d=e.target.closest('[data-cdel]');
  if(d){e.stopPropagation();if(!await confirmDialog('Delete this comment?','It will be removed for everyone.'))return;
    try{await deleteDoc(doc(db,'comments',d.dataset.cdel));toast('Comment deleted')}catch(x){console.error(x);toast('Couldn’t delete ('+(x?.code||'error')+')')}}
},true);
document.addEventListener('submit',async e=>{
  const f=e.target.closest('[data-cform]');if(!f)return;e.preventDefault();
  const k=f.dataset.cform,[type,...rest]=k.split(':'),targetId=rest.join(':'),t=f.querySelector('textarea'),text=t.value.trim();
  if(!text)return;if(text.length>MAX){toast(`Comments are limited to ${MAX} characters`);return}
  if(!await ensureProfile())return;
  const btn=f.querySelector('button');btn.disabled=true;
  const live=()=>document.querySelectorAll(`textarea[data-cin="${CSS.escape(k)}"]`);drafts.delete(k);live().forEach(x=>{x.value='';grow(x)});focusKey=k;caret=0;
  try{await addDoc(collection(db,'comments'),{type,targetId,text,by:state.uid,byName:(state.me.displayName||'').slice(0,60),at:serverTimestamp()});
    const owner=f.dataset.owner,where_=type==='kit'?'kit':type==='beat'?'beat':'beat for sale',link=type==='kit'?'library.html#browse':type==='beat'?`beats.html?beat=${encodeURIComponent(targetId)}`:`market.html#L-${encodeURIComponent(targetId)}`;
    if(owner)sendNotif(owner,'comment',`${myName()} commented on your ${where_}: “${text.slice(0,60)}${text.length>60?'…':''}”`,link)}
  catch(x){drafts.set(k,text);live().forEach(y=>{y.value=text;grow(y)});console.error(x);toast(x?.code==='permission-denied'&&state.banned?'Your account has been suspended from posting.':'Couldn’t post ('+(x?.code||'error')+')')}
  btn.disabled=false;
},true);

if(fbOk)onSnapshot(query(collection(db,'comments'),orderBy('at','desc'),limit(3000)),s=>{comments=s.docs.map(d=>({id:d.id,...d.data()}));loaded=true;notify()},e=>{console.error(e);loaded=true;notify()});
else loaded=true;
onUser(notify);
