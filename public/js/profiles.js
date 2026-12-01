// User profiles: unique @username, display name, profile picture. Also renders the nav user chip.
import { $, esc, toast, modal, PADC } from './core.js?v=20261130l';
import { db, fbOk, state, onUser, signIn, collection, doc, getDoc, onSnapshot, writeBatch, serverTimestamp } from './fb.js?v=20261130l';

export const profiles=new Map();
let loaded=false;const subs=new Set();
export const onProfiles=cb=>{subs.add(cb);if(loaded)cb()};
const notify=()=>subs.forEach(f=>{try{f()}catch(e){console.error(e)}});
export const myProfile=()=>state.uid?profiles.get(state.uid)||null:null;

const hash=s=>{let h=0;for(const c of String(s||''))h=(h*31+c.charCodeAt(0))|0;return Math.abs(h)};
const okAvatar=a=>typeof a==='string'&&(/^data:image\/(jpeg|png|webp);base64,/.test(a)||/^https:\/\/[a-z0-9-]+\.googleusercontent\.com\//.test(a))?a:'';
export const HANDLE=/^[a-z0-9_]{3,20}$/;

export function avatar(uid,fallback='',cls=''){
  const p=profiles.get(uid),src=p&&okAvatar(p.avatar),n=(p&&(p.name||p.username))||fallback||'?';
  if(src)return `<img class="av ${cls}" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
  return `<span class="av ${cls}" style="--c:${PADC[hash(uid)%PADC.length]}" aria-hidden="true">${esc(n.trim().charAt(0).toUpperCase()||'?')}</span>`;
}
export const handleOf=(uid,fallback)=>{const p=profiles.get(uid);return p&&p.username?'@'+p.username:(fallback||'Someone')};
export function byline(uid,fallback){
  const you=uid&&uid===state.uid;
  return `<a class="byline" href="profile.html?u=${encodeURIComponent(uid||'')}" title="See profile">${avatar(uid,fallback)}<span>${esc(handleOf(uid,fallback))}${you?' <em>(you)</em>':''}</span></a>`;
}

// ---- nav chip ----
function adminLink(){
  const nl=document.querySelector('.navlinks');if(!nl)return;let a=nl.querySelector('a.admin');
  if(state.admin&&!a){a=document.createElement('a');a.className='l admin';a.href='admin.html';a.textContent='Admin';if(/admin\.html$/.test(location.pathname))a.setAttribute('aria-current','page');nl.appendChild(a)}
  if(!state.admin&&a)a.remove();
}
function renderNav(){
  const box=$('#navUser');if(!box)return;
  adminLink();
  if(!fbOk){box.hidden=true;return}
  if(!state.me){box.innerHTML='<button class="btn sm navbtn" type="button" id="authBtn">Sign in</button>';box.querySelector('#authBtn').onclick=signIn;return}
  const p=myProfile();
  box.innerHTML=`<a class="navme" href="profile.html" title="Your profile">${avatar(state.uid,state.me.displayName)}<span>${esc(p&&p.username?'@'+p.username:'Set up profile')}</span></a>`;
}

// ---- picture processing: center-crop to 160px JPEG ----
async function fileToAvatar(file){
  if(!/^image\//.test(file.type))throw new Error('Choose an image file');
  const bmp=await createImageBitmap(file);const S=160,c=document.createElement('canvas');c.width=c.height=S;
  const m=Math.min(bmp.width,bmp.height),g=c.getContext('2d');g.drawImage(bmp,(bmp.width-m)/2,(bmp.height-m)/2,m,m,0,0,S,S);
  let q=.85,url=c.toDataURL('image/jpeg',q);while(url.length>60000&&q>.4){q-=.1;url=c.toDataURL('image/jpeg',q)}
  return url;
}

// ---- edit profile dialog ----
export async function editProfile({first=false}={}){
  if(!state.me){signIn();return false}
  const cur=myProfile()||{};
  const suggest=(cur.username||(state.me.displayName||state.me.email||'producer').toLowerCase().replace(/[^a-z0-9_]+/g,'_').replace(/^_+|_+$/g,'').slice(0,20)).padEnd(3,'0');
  let pic=cur.avatar!==undefined?cur.avatar:(okAvatar(state.me.photoURL||'')||'');
  const f=document.createElement('div');f.className='pform';
  f.innerHTML=`<div class="pic-row"><div class="pic-prev"></div><div class="row">
      <label class="btn sm alt filebtn">Upload picture<input type="file" accept="image/*" hidden></label>
      ${state.me.photoURL?'<button type="button" class="btn sm alt" data-g>Use Google photo</button>':''}
      <button type="button" class="btn sm alt" data-x>Remove</button></div></div>
    <div><label for="pUser">Username</label><div class="handle"><span>@</span><input id="pUser" maxlength="20" autocomplete="off" spellcheck="false"></div>
      <span class="note">3–20 characters: lowercase letters, numbers, underscores. Shown on everything you post.</span></div>
    <div><label for="pName">Display name (optional)</label><input id="pName" maxlength="40"></div>
    <p class="note perr" role="alert"></p>`;
  const prev=f.querySelector('.pic-prev'),err=f.querySelector('.perr'),u=f.querySelector('#pUser'),n=f.querySelector('#pName');
  const showPic=()=>{prev.innerHTML=pic?`<img class="av xl" src="${esc(pic)}" alt="" referrerpolicy="no-referrer">`:`<span class="av xl" style="--c:${PADC[hash(state.uid)%PADC.length]}">${esc((n.value||u.value||'?').charAt(0).toUpperCase())}</span>`};
  u.value=suggest;n.value=cur.name||state.me.displayName||'';showPic();
  u.addEventListener('input',()=>{u.value=u.value.toLowerCase().replace(/[^a-z0-9_]/g,'');err.textContent='';showPic()});
  f.querySelector('input[type=file]').addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;try{pic=await fileToAvatar(file);showPic()}catch(x){err.textContent=x.message||'Couldn’t read that image.'}});
  f.querySelector('[data-g]')?.addEventListener('click',()=>{pic=okAvatar(state.me.photoURL)||'';showPic()});
  f.querySelector('[data-x]').addEventListener('click',()=>{pic='';showPic()});
  return modal({title:first?'Pick your username':'Edit profile',body:f,ok:'Save profile',cancel:first?'Later':'Cancel',setup:{validate:async()=>{
    const h=u.value.trim();if(!HANDLE.test(h)){err.textContent='Usernames need 3–20 lowercase letters, numbers or underscores.';return false}
    try{
      if(h!==cur.username){const taken=await getDoc(doc(db,'usernames',h));if(taken.exists()&&taken.data().uid!==state.uid){err.textContent=`@${h} is taken — try another.`;return false}}
      const b=writeBatch(db);
      if(h!==cur.username){b.set(doc(db,'usernames',h),{uid:state.uid});if(cur.username)b.delete(doc(db,'usernames',cur.username))}
      b.set(doc(db,'users',state.uid),{username:h,name:n.value.trim().slice(0,40),avatar:pic||'',updatedAt:serverTimestamp()});
      await b.commit();toast('Profile saved');return true;
    }catch(x){console.error(x);err.textContent='Couldn’t save ('+(x?.code||'error')+'). If this keeps happening, republish firestore.rules.';return false}
  }}});
}

// ---- boot ----
let asked=false;
function maybeOnboard(){if(!loaded||!state.me||asked)return;if(!profiles.has(state.uid)){asked=true;editProfile({first:true})}}
if(fbOk){
  onSnapshot(collection(db,'users'),s=>{profiles.clear();s.docs.forEach(d=>profiles.set(d.id,d.data()));loaded=true;notify();renderNav();maybeOnboard()},e=>{console.error(e);loaded=true;notify();renderNav()});
}else{loaded=true}
onUser(()=>{renderNav();maybeOnboard()});
renderNav();
// Make sure the poster has a username before they post. Resolves true when ready.
export async function ensureProfile(){if(!state.me){signIn();return false}if(state.banned){toast('Your account has been suspended from posting.');return false}if(myProfile())return true;return !!(await editProfile({first:true}))&&!!myProfile()}
