// Props on kits ("chops"). One vote doc per (kit, user): kitvotes/<kitId>_<uid>.
import { notify as sendNotif } from './notify.js?v=20261201a';
import { myName } from './social.js?v=20261201a';
// Powers the Props button on kit cards and the weekly Charts page.
import { esc, toast } from './core.js?v=20261201a';
import { db, fbOk, state, onUser, signIn, collection, doc, setDoc, deleteDoc, onSnapshot, serverTimestamp } from './fb.js?v=20261201a';
import { ms } from './core.js?v=20261201a';

export let votes=[];let loaded=false;const subs=new Set();
export const onVotes=cb=>{subs.add(cb);if(loaded)cb()};
const notify=()=>subs.forEach(f=>{try{f()}catch(e){console.error(e)}});

// Weeks run Monday 00:00 → Monday 00:00, UTC, so everyone sees the same chart.
export const weekStart=(d=new Date())=>{const t=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()));const dow=(t.getUTCDay()+6)%7;t.setUTCDate(t.getUTCDate()-dow);return t};
export const addWeeks=(d,n)=>new Date(d.getTime()+n*7*864e5);

// Counts per kit, optionally only for votes cast in [from, to).
export function counts(from=null,to=null){
  const c=new Map();
  for(const v of votes){const t=ms(v.at);if(from&&t<from.getTime())continue;if(to&&t>=to.getTime())continue;c.set(v.kitId,(c.get(v.kitId)||0)+1)}
  return c;
}
export const mine=kitId=>!!state.uid&&votes.some(v=>v.kitId===kitId&&v.uid===state.uid);
const total=kitId=>votes.reduce((n,v)=>n+(v.kitId===kitId),0);

export function voteBtn(kit){
  if(!fbOk)return '';
  const on=mine(kit.id),own=state.uid&&kit.by===state.uid,n=total(kit.id);
  return `<button type="button" class="btn sm ${on?'':'alt'} vote" data-vote="${esc(kit.id)}" data-owner="${esc(kit.by||'')}" aria-pressed="${on}" ${own?'disabled title="You can’t give props to your own kit"':'title="Give props"'}>▲ Props ${n}</button>`;
}

async function toggle(kitId,owner,btn){
  if(!state.me){toast('Sign in to give props');signIn();return}
  if(state.banned){toast('Your account has been suspended from posting.');return}
  if(owner&&owner===state.uid){toast('You can’t give props to your own kit');return}
  const ref=doc(db,'kitvotes',`${kitId}_${state.uid}`);btn&&(btn.disabled=true);
  try{if(mine(kitId))await deleteDoc(ref);else{await setDoc(ref,{kitId,uid:state.uid,at:serverTimestamp()});if(owner)sendNotif(owner,'props',`${myName()} gave props to your kit`,'library.html#browse')}}
  catch(e){console.error(e);toast('Couldn’t give props ('+(e?.code||'error')+')')}
  btn&&(btn.disabled=false);
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-vote]');if(!b||b.disabled)return;e.preventDefault();e.stopPropagation();toggle(b.dataset.vote,b.dataset.owner,b)},true);

if(fbOk)onSnapshot(collection(db,'kitvotes'),s=>{votes=s.docs.map(d=>({id:d.id,...d.data()}));loaded=true;notify()},e=>{console.error(e);loaded=true;notify()});
else loaded=true;
onUser(notify);
