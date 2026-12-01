// "Report" buttons for kits, flips, beats and profiles. Any page that renders reportBtn() gets the handler.
import { esc, toast, modal } from './core.js?v=20261201m';
import { db, fbOk, state, signIn, doc, setDoc, serverTimestamp } from './fb.js?v=20261201m';

export const REASONS=[
  ['uncleared','Uncleared or ripped copyrighted audio'],
  ['scam','Scam, fake checkout or not delivered (market)'],
  ['rights-label','Wrong rights label (says original/cleared but isn’t)'],
  ['offensive','Offensive or hateful content'],
  ['spam','Spam or misleading'],
  ['other','Something else']];
const TYPES={kit:'kit',flip:'flip',beat:'beat',listing:'listing',user:'profile',idrequest:'Sample ID request',battle:'battle',battleentry:'battle entry',tournament:'tournament'};

// type: kit | flip | beat | user ; id: the item's doc id (uid for users); owner: uploader uid; label: shown to admins
export function reportBtn(type,id,owner,label){
  if(!fbOk||!TYPES[type]||(state.uid&&owner===state.uid))return '';
  return `<button type="button" class="btn sm ghost report" data-report="${esc(type)}" data-rid="${esc(id)}" data-owner="${esc(owner||'')}" data-label="${esc(String(label||'').slice(0,80))}" title="Report this ${TYPES[type]}">⚑ Report</button>`;
}

export async function report(type,id,owner,label){
  if(!state.me){toast('Sign in to report');signIn();return}
  const f=document.createElement('div');f.className='pform';
  f.innerHTML=`<p class="note" style="margin:0">Reports go to The Chop Shop’s admins. They can remove the ${TYPES[type]} and ban accounts that break the rules.</p>
   <fieldset class="reasons"><legend>What’s wrong?</legend>${REASONS.map(([v,t],i)=>`<label class="chk"><input type="radio" name="rr" value="${v}"${i===0&&type==='kit'?' checked':''}> ${esc(t)}</label>`).join('')}</fieldset>
   <div><label for="rNote">Details (optional)</label><textarea id="rNote" maxlength="500" placeholder="e.g. pad 3 is the hook from a 1972 Stax record"></textarea></div>
   <p class="note perr" role="alert"></p>`;
  const err=f.querySelector('.perr');
  const sent=await modal({title:`Report this ${TYPES[type]}`,body:f,ok:'Send report',setup:{validate:async()=>{
    const r=f.querySelector('input[name=rr]:checked');if(!r){err.textContent='Pick a reason.';return false}
    try{
      await setDoc(doc(db,'reports',`${type}_${id}_${state.uid}`),{type,target:id,owner:owner||'',label:String(label||'').slice(0,80),reason:r.value,note:f.querySelector('#rNote').value.trim().slice(0,500),by:state.uid,status:'open',at:serverTimestamp()});
      return true;
    }catch(x){console.error(x);err.textContent=x?.code==='permission-denied'?(state.banned?'Your account can’t send reports.':'You’ve already reported this — the admins have it.'):'Couldn’t send the report ('+(x?.code||'error')+').';return false}
  }}});
  if(sent)toast('Thanks — the admins will take a look');
}

document.addEventListener('click',e=>{const b=e.target.closest('[data-report]');if(!b)return;e.preventDefault();e.stopPropagation();report(b.dataset.report,b.dataset.rid,b.dataset.owner,b.dataset.label)},true);
