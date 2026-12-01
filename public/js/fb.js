// Firebase setup, auth state and the nav Sign in button.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, updateDoc, onSnapshot, query, orderBy, limit, where, serverTimestamp, writeBatch, increment } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getAnalytics, isSupported } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js';
import { firebaseConfig } from '../firebase-config.js?v=20261201g';
import { toast } from './core.js?v=20261201g';

export { collection, doc, getDoc, getDocs, setDoc, addDoc, deleteDoc, updateDoc, onSnapshot, query, orderBy, limit, where, serverTimestamp, writeBatch, increment };
export const fbOk=!!(firebaseConfig&&firebaseConfig.apiKey&&!String(firebaseConfig.apiKey).startsWith('YOUR_'));
export let db=null,auth=null;
export const state={me:null,uid:null,admin:false,banned:false,ready:false};
const listeners=new Set();
export const onUser=cb=>{listeners.add(cb);if(state.ready)cb(state)};

if(fbOk){
  const app=initializeApp(firebaseConfig);db=getFirestore(app);auth=getAuth(app);
  isSupported().then(ok=>{if(ok)getAnalytics(app)}).catch(()=>{});
  onAuthStateChanged(auth,async u=>{
    state.me=u;state.uid=u?u.uid:null;state.admin=false;state.banned=false;
    if(u){
      try{state.admin=(await getDoc(doc(db,'admins',u.uid))).exists()}catch{}
      try{state.banned=(await getDoc(doc(db,'banned',u.uid))).exists()}catch{}
    }
    state.ready=true;listeners.forEach(f=>f(state));
  });
}else{state.ready=true}

export const signIn=async()=>{try{await signInWithPopup(auth,new GoogleAuthProvider())}catch(e){if(e?.code!=='auth/popup-closed-by-user')toast('Sign-in didn’t work: '+(e?.code||'error'))}};
export const signOutUser=()=>signOut(auth);

// Live-subscribe a query into a setter, with a 10 s "can't reach" fallback.
export const sub=(q,set,el,label)=>{
  if(!fbOk){if(el)el.innerHTML='<div class="empty">Firebase isn’t configured yet.</div>';return}
  const t=setTimeout(()=>{if(el)el.innerHTML=`<div class="empty">Can’t reach the ${label} yet.</div>`},10000);
  onSnapshot(q,s=>{clearTimeout(t);set(s.docs.map(d=>({id:d.id,...d.data()})))},err=>{clearTimeout(t);console.error(err);if(el)el.innerHTML=`<div class="empty">The ${label} isn’t available right now.</div>`});
};
export const needSignIn=el=>{el.textContent=!fbOk?'Firebase isn’t configured yet.':state.banned?'Your account has been suspended from posting.':'Sign in with Google first (top right).'};
export const canDelete=by=>!!state.uid&&(by===state.uid||state.admin);
