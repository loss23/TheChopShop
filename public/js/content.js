// Delete helpers shared by the library, flips, beat maker and profile pages.
import { toast, confirmDialog } from './core.js?v=20261201n';
import { db, state, doc, deleteDoc, collection, query, where, getDocs } from './fb.js?v=20261201n';

const fail=(what,e)=>{console.error(e);toast(`Couldn’t delete ${what} (${e?.code||'error'})`)};

export async function deleteKit(p,{force=false}={}){
  if(!force&&!await confirmDialog('Delete this kit?',`“${p.name}” and its ${(p.chops||[]).length} chops will be removed from the library for everyone. Beats that use it will fall back to synth drums.`))return false;
  try{await deleteDoc(doc(db,'packs',p.id))}catch(e){fail('the kit',e);return false}
  let missed=0;for(const c of p.chops||[]){try{await deleteDoc(doc(db,'chopaudio',c.id))}catch{missed++}}
  if(!force)toast(missed?`Kit deleted (${missed} audio files left behind)`:'Kit deleted');return true;
}
export async function deleteFlip(f,props=[],{force=false}={}){
  if(!force&&!await confirmDialog('Delete this flip?',`“${f.title}” will be removed from the flips board.`))return false;
  try{await deleteDoc(doc(db,'flips',f.id))}catch(e){fail('the flip',e);return false}
  for(const pr of props.filter(x=>x.flipId===f.id&&x.uid===state.uid)){try{await deleteDoc(doc(db,'props',pr.id))}catch{}}
  if(!force)toast('Flip deleted');return true;
}
export async function deleteBeat(b,{force=false}={}){
  if(!force&&!await confirmDialog('Delete this beat?',`“${b.name}” will be removed from community beats.`))return false;
  try{await deleteDoc(doc(db,'beats',b.id));if(!force)toast('Beat deleted');return true}catch(e){fail('the beat',e);return false}
}
export async function deleteListing(l,{force=false}={}){
  if(!force&&!await confirmDialog('Delete this listing?',`“${l.title}” and its preview will be removed from the market.`))return false;
  try{await deleteDoc(doc(db,'listings',l.id))}catch(e){fail('the listing',e);return false}
  for(let i=0;i<Math.min(6,+l.parts||1);i++){try{await deleteDoc(doc(db,'listingaudio',`${l.id}-${i}`))}catch{}}
  if(!force)toast('Listing deleted');return true;
}

// Beat battles: battles/{id}, battleentries/{battle}_{uid} (+ battleaudio/{battle}_{uid}-{part}), battlevotes/{battle}_{uid}
export async function deleteBattleEntry(e,{force=false}={}){
  if(!force&&!await confirmDialog('Delete this entry?',`“${e.title}” will be removed from the battle${e.by===state.uid?'. You can enter again while entries are open':''}.`))return false;
  for(let i=0;i<Math.min(8,+e.parts||1);i++){try{await deleteDoc(doc(db,'battleaudio',`${e.id}-${i}`))}catch{}}
  try{await deleteDoc(doc(db,'battleentries',e.id))}catch(x){fail('the entry',x);return false}
  if(!force)toast('Entry deleted');return true;
}
export async function deleteBattle(b,{force=false}={}){
  if(!force&&!await confirmDialog('Delete this battle?',`“${b.title}”, its entries and its votes will be removed for everyone.`))return false;
  try{
    const [en,vo]=await Promise.all([getDocs(query(collection(db,'battleentries'),where('battle','==',b.id))),getDocs(query(collection(db,'battlevotes'),where('battle','==',b.id)))]);
    for(const d of vo.docs){try{await deleteDoc(doc(db,'battlevotes',d.id))}catch{}}
    for(const d of en.docs)await deleteBattleEntry({id:d.id,...d.data()},{force:true});
    await deleteDoc(doc(db,'battles',b.id));
  }catch(e){fail('the battle',e);return false}
  if(!force)toast('Battle deleted');return true;
}
// Tournaments: tournaments/{id}, tsignups/{id}_{uid}, tentries/{id}_{round}_{uid} (+ taudio parts), tvotes
export async function deleteTournament(t,{force=false}={}){
  if(!force&&!await confirmDialog('Delete this tournament?',`“${t.title}”, its sign-ups, beats and votes will be removed for everyone.`))return false;
  try{
    const q=c=>getDocs(query(collection(db,c),where('t','==',t.id)));const [su,en,vo]=await Promise.all([q('tsignups'),q('tentries'),q('tvotes')]);
    for(const d of vo.docs){try{await deleteDoc(doc(db,'tvotes',d.id))}catch{}}
    for(const d of en.docs){const e=d.data();for(let i=0;i<Math.min(8,+e.parts||1);i++){try{await deleteDoc(doc(db,'taudio',`${d.id}-${i}`))}catch{}}try{await deleteDoc(doc(db,'tentries',d.id))}catch{}}
    for(const d of su.docs){try{await deleteDoc(doc(db,'tsignups',d.id))}catch{}}
    await deleteDoc(doc(db,'tournaments',t.id));
  }catch(e){fail('the tournament',e);return false}
  if(!force)toast('Tournament deleted');return true;
}
