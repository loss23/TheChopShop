// Delete helpers shared by the library, flips, beat maker and profile pages.
import { toast, confirmDialog } from './core.js?v=20261130c';
import { db, state, doc, deleteDoc } from './fb.js?v=20261130c';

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
