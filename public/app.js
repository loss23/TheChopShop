import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getFirestore, collection, doc, getDoc, setDoc, addDoc, deleteDoc, onSnapshot, query, orderBy, limit, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getAnalytics, isSupported } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js';
import { firebaseConfig } from './firebase-config.js';

const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl=u=>/^https:\/\//i.test(String(u||''))?String(u):'';
const toast=t=>{const e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove('on'),2200)};
const copy=async t=>{try{await navigator.clipboard.writeText(t);toast('Copied')}catch{toast('Select the text and copy it manually')}};
const PADC=['#e2621b','#e8a628','#c84a17','#9aa33e','#f1e6cf','#d9822b','#c9a27a','#e5c062'];

/* ---------- hero waveform ---------- */
const hs=$('#heroSvg');
const drawHero=()=>{const W=hs.clientWidth,H=hs.clientHeight;if(!W)return;
 let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
 const n=Math.floor(W/5),slices=8,mid=H*.5;let bars='',regs='';
 for(let s=0;s<slices;s++){const x=s*W/slices;regs+=`<rect x="${x+2}" y="14" width="${W/slices-4}" height="${H-28}" rx="8" fill="${s%2?'rgba(59,36,22,.16)':'rgba(255,247,232,.10)'}"/><text x="${x+10}" y="38" font-family="Shrikhand" font-size="${W<520?14:18}" fill="#fff7e8">${s+1}</text>`}
 for(let i=0;i<n;i++){const t=i/n,beat=Math.pow(1-((t*slices)%1),3);const a=(0.18+0.62*beat*(0.6+0.4*rnd()))*(H*.36)*(0.55+0.45*rnd());bars+=`<rect x="${i*5}" y="${mid-a}" width="3" height="${a*2}" rx="1.5" fill="#fff7e8"/>`}
 hs.innerHTML=regs+bars;};
const heroRO=new ResizeObserver(drawHero);heroRO.observe(hs);

/* ---------- finder ---------- */
const DIR=[
 {n:'Universal Music Publishing Group',t:'Publisher',a:['umpg','universal music publishing','universal publishing','polygram','rondor'],u:'https://www.umusicpub.com/',x:'Each territory office has a "How to License Music" page. Its U.S. (Nashville) page lists umpg.licensing@umusic.com.'},
 {n:'Sony Music Publishing',t:'Publisher',a:['sony music publishing','sony/atv','sony atv','emi','emi april','emi blackwood','jobete','famous music'],u:'https://www.sonymusicpub.com/',x:'Owns the former EMI Music Publishing catalog, including Jobete (Motown songs).'},
 {n:'Warner Chappell Music',t:'Publisher',a:['warner chappell','warner/chappell','chappell','warner-tamerlane','warner tamerlane','wb music'],u:'https://www.warnerchappell.com/',x:''},
 {n:'Kobalt Music',t:'Publisher',a:['kobalt'],u:'https://www.kobaltmusic.com/',x:''},
 {n:'BMG Rights Management',t:'Publisher & label',a:['bmg','chrysalis'],u:'https://www.bmg.com/',x:''},
 {n:'Concord',t:'Publisher & label',a:['concord','fantasy','stax','prestige','riverside','imagem','boosey'],u:'https://concord.com/',x:'Stax: later-era masters sit with Concord; pre-1968 Stax masters went to Atlantic (Warner). Check the release year.'},
 {n:'Reservoir Media',t:'Publisher & label',a:['reservoir','tommy boy'],u:'https://www.reservoir-media.com/',x:''},
 {n:'Primary Wave',t:'Publisher',a:['primary wave'],u:'https://www.primarywave.com/',x:''},
 {n:'Universal Music Group',t:'Masters',a:['umg','universal','motown','def jam','island','capitol','interscope','geffen','verve','blue note','chess','mca','polydor','mercury','a&m','decca','impulse'],u:'https://www.universalmusic.com/',x:'Master licensing runs through the local UMG company in the country of release.'},
 {n:'Sony Music Entertainment',t:'Masters',a:['sony music','columbia','rca','epic','legacy','arista','jive','okeh'],u:'https://www.sonymusic.com/',x:"Sony Music's European licensing page has a recording-rights request form, and reminds you publishing is cleared separately."},
 {n:'Warner Music Group',t:'Masters',a:['wmg','warner','atlantic','elektra','asylum','rhino','reprise','warner bros','atco','sire','nonesuch','parlophone'],u:'https://www.wmg.com/',x:''}];
const HELP=[
 {n:'Songview',d:'ASCAP + BMI (with SESAC and GMR data) song ownership, splits and publisher contacts.',u:'https://repertoire.bmi.com/'},
 {n:'The MLC',d:'Who administers U.S. mechanical rights for a song.',u:'https://portal.themlc.com/search'},
 {n:'DMG Clearances',d:'Long-running sample clearance house for labels and artists.',u:'https://www.dmgclearances.com/'},
 {n:'Tracklib',d:'Marketplace of original records licensed for sampling.',u:'https://www.tracklib.com/'}];
const card=d=>`<div class="card"><span class="pill">${esc(d.t||'Resource')}</span><h3 style="margin-top:8px">${esc(d.n)}</h3>${d.d?`<p class="note">${esc(d.d)}</p>`:''}${d.x?`<p class="note">${esc(d.x)}</p>`:''}<a href="${d.u}">${esc(d.u.replace(/^https:\/\/(www\.)?/,'').replace(/\/$/,''))}</a></div>`;
$('#dirGrid').innerHTML=DIR.map(card).join('');$('#helpGrid').innerHTML=HELP.map(card).join('');
let lastQ='';
const lookups=q=>{const e=encodeURIComponent(q);return[
 ['Songview (ASCAP · BMI)','Writers, publisher shares and publisher contact info — paste your search','https://repertoire.bmi.com/'],
 ['ASCAP ACE repertory','Same data from ASCAP’s side','https://www.ascap.com/repertory'],
 ['The MLC public search','Which publisher administers the song in the U.S.','https://portal.themlc.com/search'],
 ['Discogs',`Label, ℗ and © lines for the exact pressing of “${q}”`,`https://www.discogs.com/search/?q=${e}&type=all`],
 ['MusicBrainz','Recording credits and release history',`https://musicbrainz.org/search?query=${e}&type=recording`],
 ['WhoSampled','Who else sampled it, and the credits they listed',`https://www.whosampled.com/search/?q=${e}`],
 ['U.S. Copyright Office records','Registrations and ownership transfers','https://publicrecords.copyright.gov/'],
 ['Web search','Publisher and label mentions',`https://duckduckgo.com/?q=${e}+publisher+record+label`]]};
const matchDir=s=>{s=s.toLowerCase().trim();if(s.length<3)return[];return DIR.filter(d=>d.a.some(a=>s.includes(a)||(a.length>=4&&a.includes(s)))||d.n.toLowerCase().includes(s))};
$('#findForm').addEventListener('submit',ev=>{ev.preventDefault();
 const song=$('#fSong').value.trim(),art=$('#fArtist').value.trim(),own=$('#fOwner').value.trim();
 if(!song&&!art){toast('Enter a song or an artist');return}
 lastQ=[song,art].filter(Boolean).join(' ');
 $('#lookups').innerHTML=lookups(lastQ).map(([n,d,u])=>`<li><a href="${u}" target="_blank" rel="noopener"><b>${esc(n)}</b><span>${esc(d)}</span></a></li>`).join('');
 const m=own?matchDir(own):[];
 $('#contacts').innerHTML=m.length?`<div class="grid">${m.map(card).join('')}</div>`:`<div class="status">${own?`No directory match for “${esc(own)}”. `:''}Check the release credits on Discogs: the ℗ line names the master owner, the © line or publisher credit names the song's publisher. Then type them here, or look them up in Songview for direct contact info.</div>`;
 $('#mSrc').value=[song,art].filter(Boolean).join(' — ');buildMail();
 renderNotes();$('#findOut').hidden=false;$('#findOut').scrollIntoView({block:'start'});});
$('#copyQ').addEventListener('click',()=>copy(lastQ));
const buildMail=()=>{const v=id=>$(id).value.trim();
 $('#mailOut').textContent=`Subject: Sample clearance request — ${v('#mSrc')||'[song — artist]'}

Hello,

I'm ${v('#mYou')||'[name]'}, and I'd like to license a sample for my track "${v('#mTrack')||'[track title]'}".

Sampled work: ${v('#mSrc')||'[song — artist, release and year]'}
Portion used: ${v('#mTime')||'[timestamps]'}
How it's used: ${v('#mUse')}
Release plan: ${v('#mRel')}${v('#mDate')?`, targeting ${v('#mDate')}`:''}
Demo: ${v('#mDemo')||'[private link]'}

Could you confirm whether you control this ${'master recording / composition'} and what your terms would be? I'm happy to share anything else you need, and I'm requesting clearance from the other rights holders in parallel.

Thank you,
${v('#mYou')||'[name]'}`};
$('#mailForm').addEventListener('input',buildMail);buildMail();
$('#copyMail').addEventListener('click',()=>copy($('#mailOut').textContent));

/* ---------- audio core ---------- */
let AC=null;const ac=()=>AC||(AC=new (window.AudioContext||window.webkitAudioContext)());
let srcBuf=null,mono=null,cuts=[],keep=[];
const playBuf=(buf,a=0,b=null)=>{const c=ac();c.resume&&c.resume();const s=c.createBufferSource();s.buffer=buf;const g=c.createGain();s.connect(g).connect(c.destination);const d=(b??buf.duration)-a;g.gain.setValueAtTime(1,c.currentTime);g.gain.setValueAtTime(1,c.currentTime+Math.max(0,d-.01));g.gain.linearRampToValueAtTime(0,c.currentTime+d);s.start(0,a,d)};
const flash=el=>{if(!el)return;el.classList.add('hit');setTimeout(()=>el.classList.remove('hit'),120)};

/* ---------- chopper ---------- */
const drop=$('#drop'),file=$('#file');
drop.addEventListener('click',()=>file.click());drop.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();file.click()}});
['dragover','dragenter'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.add('on')}));
['dragleave','drop'].forEach(t=>drop.addEventListener(t,()=>drop.classList.remove('on')));
drop.addEventListener('drop',e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f)load(f)});
file.addEventListener('change',()=>{if(file.files[0])load(file.files[0])});
async function load(f){
 $('#fileInfo').textContent='Decoding…';$('#chopper').hidden=false;
 try{const arr=await f.arrayBuffer();srcBuf=await ac().decodeAudioData(arr);}catch{$('#fileInfo').textContent='Couldn’t decode that file. Try WAV or MP3.';srcBuf=null;return}
 const L=srcBuf.length;mono=new Float32Array(L);for(let ch=0;ch<srcBuf.numberOfChannels;ch++){const d=srcBuf.getChannelData(ch);for(let i=0;i<L;i++)mono[i]+=d[i]/srcBuf.numberOfChannels}
 $('#fileInfo').textContent=`${f.name.slice(0,40)} · ${srcBuf.duration.toFixed(2)} s`;
 if(!$('#kName').value)$('#kName').value=f.name.replace(/\.[^.]+$/,'').slice(0,60);
 even();}
const even=()=>{if(!srcBuf)return;const n=+$('#nSlices').value;cuts=[];for(let i=1;i<n;i++)cuts.push(srcBuf.duration*i/n);syncKeep();render()};
const syncKeep=()=>{const n=cuts.length+1;keep=Array.from({length:n},(_,i)=>keep[i]??true)};
const bounds=()=>{const b=[0,...cuts.slice().sort((a,b)=>a-b),srcBuf.duration];return b.slice(0,-1).map((a,i)=>[a,b[i+1]])};
$('#nSlices').addEventListener('change',()=>{keep=[];even()});$('#reset').addEventListener('click',()=>{keep=[];even()});
$('#snap').addEventListener('click',()=>{if(!srcBuf)return;const sr=srcBuf.sampleRate,hop=256,E=[];for(let i=0;i+hop<mono.length;i+=hop){let s=0;for(let j=0;j<hop;j++)s+=mono[i+j]**2;E.push(s)}
 const flux=E.map((e,i)=>Math.max(0,e-(E[i-1]||0)));const win=Math.round(.12*sr/hop);
 cuts=cuts.map(c=>{const k=Math.round(c*sr/hop);let best=k,bv=-1;for(let j=Math.max(1,k-win);j<Math.min(flux.length,k+win);j++)if(flux[j]>bv){bv=flux[j];best=j}return best*hop/sr});
 cuts=[...new Set(cuts.map(c=>+c.toFixed(4)))].filter(c=>c>0.02&&c<srcBuf.duration-.02);syncKeep();render();toast('Cuts snapped to hits')});
const wv=$('#wave'),wc=$('#waveC');
const drawWave=()=>{if(!srcBuf||!wv.clientWidth)return;const W=wv.clientWidth,H=wv.clientHeight,dpr=devicePixelRatio||1;wc.width=W*dpr;wc.height=H*dpr;const g=wc.getContext('2d');g.scale(dpr,dpr);g.clearRect(0,0,W,H);
 const bs=bounds();bs.forEach(([a,b],i)=>{g.fillStyle=PADC[i%8]+(keep[i]?'33':'0f');g.fillRect(a/srcBuf.duration*W,0,(b-a)/srcBuf.duration*W,H)});
 const step=mono.length/W;g.fillStyle='#f1e6cf';
 for(let x=0;x<W;x++){let mx=0;const s=Math.floor(x*step),e=Math.floor((x+1)*step);for(let i=s;i<e;i+=Math.max(1,Math.floor((e-s)/64)))mx=Math.max(mx,Math.abs(mono[i]));const h=Math.max(1,mx*H*.46);g.fillRect(x,H/2-h,1,h*2)}
 g.fillStyle='#e8a628';cuts.forEach(c=>{const x=c/srcBuf.duration*W;g.fillRect(x-1,0,2,H);g.beginPath();g.moveTo(x-6,0);g.lineTo(x+6,0);g.lineTo(x,9);g.fill()});
 g.font="800 13px 'Work Sans'";bs.forEach(([a],i)=>{g.fillStyle='#e8a628';g.fillText(String(i+1),a/srcBuf.duration*W+5,H-8)})};
const waveRO=new ResizeObserver(drawWave);waveRO.observe(wv);
wv.addEventListener('click',e=>{if(!srcBuf)return;const r=wv.getBoundingClientRect(),t=(e.clientX-r.left)/r.width*srcBuf.duration;const px=srcBuf.duration/r.width;
 const near=cuts.findIndex(c=>Math.abs(c-t)<px*7);if(near>=0)cuts.splice(near,1);else if(cuts.length<15)cuts.push(t);else{toast('16 slices max');return}
 cuts.sort((a,b)=>a-b);keep=[];syncKeep();render()});
const KEYS='1234567890qwerty';
const renderPads=()=>{const bs=bounds();$('#pads').innerHTML=bs.map(([a,b],i)=>`<button class="pad ${keep[i]?'':'off'}" data-i="${i}" style="background:${PADC[i%8]}" aria-label="Play slice ${i+1}">${i+1}<small>${(b-a).toFixed(2)} s · ${KEYS[i]||''}</small><span class="x" data-x="${i}" role="button" aria-label="${keep[i]?'Exclude':'Include'} slice ${i+1}">${keep[i]?'×':'+'}</span></button>`).join('')};
const render=()=>{renderPads();drawWave()};
$('#pads').addEventListener('click',e=>{const x=e.target.closest('[data-x]');if(x){e.stopPropagation();const i=+x.dataset.x;keep[i]=!keep[i];render();return}const p=e.target.closest('.pad');if(!p)return;const [a,b]=bounds()[+p.dataset.i];playBuf(srcBuf,a,b);flash(p)});
document.addEventListener('keydown',e=>{if(!srcBuf||e.metaKey||e.ctrlKey||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;const i=KEYS.indexOf(e.key.toLowerCase());const bs=bounds();if(i>=0&&i<bs.length){playBuf(srcBuf,...bs[i]);flash($(`#pads .pad[data-i="${i}"]`))}});

/* ---------- encode / decode ---------- */
const SR=44100,MAXS=5;
async function sliceToPCM(a,b){const dur=Math.min(b-a,MAXS);const len=Math.max(1,Math.round(dur*SR));const oc=new OfflineAudioContext(1,len,SR);const s=oc.createBufferSource();s.buffer=srcBuf;s.connect(oc.destination);s.start(0,a,dur);const out=await oc.startRendering();const f=out.getChannelData(0);const pcm=new Int16Array(len);const fade=Math.min(64,len);for(let i=0;i<len;i++){let v=f[i];if(i>len-fade)v*=(len-i)/fade;pcm[i]=Math.max(-32768,Math.min(32767,Math.round(v*32767)))}return pcm}
const toB64=pcm=>{const u=new Uint8Array(pcm.buffer);let s='';for(let i=0;i<u.length;i+=0x8000)s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));return btoa(s)};
const fromB64=b=>{const s=atob(b);const u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return new Int16Array(u.buffer)};
const pcmToBuf=(pcm,sr=SR)=>{const b=ac().createBuffer(1,pcm.length,sr);const d=b.getChannelData(0);for(let i=0;i<pcm.length;i++)d[i]=pcm[i]/32768;return b};
const wav=(pcm,sr=SR)=>{const n=pcm.length*2,v=new DataView(new ArrayBuffer(44+n));const w=(o,s)=>[...s].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));w(0,'RIFF');v.setUint32(4,36+n,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,n,true);new Uint8Array(v.buffer,44).set(new Uint8Array(pcm.buffer));return new Uint8Array(v.buffer)};
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return u=>{let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=t[(c^u[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0}})();
const zip=files=>{const enc=new TextEncoder(),parts=[],cen=[];let off=0;for(const f of files){const nm=enc.encode(f.name),crc=CRC(f.data),sz=f.data.length;const h=new DataView(new ArrayBuffer(30));h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint32(14,crc,true);h.setUint32(18,sz,true);h.setUint32(22,sz,true);h.setUint16(26,nm.length,true);parts.push(new Uint8Array(h.buffer),nm,f.data);
 const c=new DataView(new ArrayBuffer(46));c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint32(16,crc,true);c.setUint32(20,sz,true);c.setUint32(24,sz,true);c.setUint16(28,nm.length,true);c.setUint32(42,off,true);cen.push(new Uint8Array(c.buffer),nm);off+=30+nm.length+sz}
 const cs=cen.reduce((s,p)=>s+p.length,0),e=new DataView(new ArrayBuffer(22));e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,cs,true);e.setUint32(16,off,true);return new Blob([...parts,...cen,new Uint8Array(e.buffer)])};

/* ---------- Firebase ---------- */
const fbOk=!!(firebaseConfig&&firebaseConfig.apiKey&&!String(firebaseConfig.apiKey).startsWith('YOUR_'));
let db=null,auth=null,me=null,uid=null,admin=false,packs=[],flips=[],props=[];
const audioCache={};
const ms=v=>v&&v.toMillis?v.toMillis():(+v||Date.now());
const authBtn=$('#authBtn');
const setAuthUI=()=>{authBtn.textContent=me?`Sign out ${(me.displayName||'').split(' ')[0]}`.trim():'Sign in';$('#kSave').disabled=!me;renderPacks();renderFlips()};
if(!fbOk){
 $('#packs').innerHTML='<div class="empty">Firebase isn’t configured yet. Add your project keys to firebase-config.js. You can still chop and audition locally.</div>';
 $('#flipList').innerHTML='<div class="empty">Firebase isn’t configured yet.</div>';authBtn.hidden=true;$('#kSave').disabled=true;
}else{
 const app=initializeApp(firebaseConfig);db=getFirestore(app);auth=getAuth(app);
 isSupported().then(ok=>{if(ok)getAnalytics(app)}).catch(()=>{});
 authBtn.addEventListener('click',async()=>{try{me?await signOut(auth):await signInWithPopup(auth,new GoogleAuthProvider())}catch(e){if(e?.code!=='auth/popup-closed-by-user')toast('Sign-in didn’t work: '+(e?.code||'error'))}});
 onAuthStateChanged(auth,async u=>{me=u;uid=u?u.uid:null;admin=false;
  if(u){try{admin=(await getDoc(doc(db,'admins',u.uid))).exists()}catch{}}
  setAuthUI()});
 const sub=(q,set,el,label)=>{const t=setTimeout(()=>{el.innerHTML=`<div class="empty">Can’t reach the ${label} yet.</div>`},10000);
  onSnapshot(q,s=>{clearTimeout(t);set(s.docs.map(d=>({id:d.id,...d.data()})))},err=>{clearTimeout(t);console.error(err);el.innerHTML=`<div class="empty">The ${label} isn’t available right now.</div>`})};
 sub(query(collection(db,'packs'),orderBy('at','desc'),limit(300)),v=>{packs=v;renderPacks();renderNotes()},$('#packs'),'library');
 sub(query(collection(db,'flips'),orderBy('at','desc'),limit(500)),v=>{flips=v;renderFlips();renderNotes()},$('#flipList'),'flips board');
 sub(collection(db,'props'),v=>{props=v;renderFlips()},$('#flipList'),'flips board');
}
const who=(id,name)=>id&&id===uid?'you':(name||'Someone');
const needSignIn=el=>{el.textContent=fbOk?'Sign in with Google first (top right).':'Firebase isn’t configured yet.'};

/* ---------- save kit ---------- */
$('#kitForm').addEventListener('submit',async e=>{e.preventDefault();const msg=$('#kMsg');
 if(!me){needSignIn(msg);return}
 if(!srcBuf){msg.textContent='Load and slice a file first.';return}
 if(!$('#kOk').checked){msg.textContent='Confirm you have the right to share these sounds.';return}
 const name=$('#kName').value.trim();if(!name){msg.textContent='Give the kit a name.';return}
 const bs=bounds().filter((_,i)=>keep[i]);if(!bs.length){msg.textContent='Keep at least one slice.';return}
 $('#kSave').disabled=true;const id='k'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);const chops=[];let trimmed=0;
 try{for(let i=0;i<bs.length;i++){msg.textContent=`Saving chop ${i+1} of ${bs.length}…`;const [a,b]=bs[i];if(b-a>MAXS)trimmed++;const pcm=await sliceToPCM(a,b);const cid=`${id}-${i}`;
   await setDoc(doc(db,'chopaudio',cid),{b64:toB64(pcm),sr:SR,pack:id,by:uid});chops.push({id:cid,d:+(pcm.length/SR).toFixed(2)})}
  await setDoc(doc(db,'packs',id),{name,src:$('#kSrc').value.trim().slice(0,100),bpm:$('#kBpm').value.trim().slice(0,6),key:$('#kKey').value.trim().slice(0,12),rights:$('#kRights').value,tags:$('#kTags').value.split(',').map(t=>t.trim().toLowerCase()).filter(Boolean).slice(0,8),chops,by:uid,byName:(me.displayName||'').slice(0,60),at:serverTimestamp()});
  msg.textContent=`Saved ${chops.length} chops${trimmed?` (${trimmed} trimmed to ${MAXS} s)`:''}.`;toast('Kit saved to the library')}
 catch(err){console.error(err);msg.textContent=err?.code==='resource-exhausted'?'The database quota is used up for today — try again tomorrow.':'Couldn’t save the kit ('+(err?.code||'error')+').'}
 $('#kSave').disabled=false});

/* ---------- library ---------- */
const RL={original:['Original','ok'],'royalty-free':['Royalty-free','warn'],cleared:['Cleared','ok']};
function renderPacks(){if(!fbOk)return;const q=$('#libQ').value.toLowerCase().trim(),r=$('#libR').value;
 const list=packs.filter(p=>(!r||p.rights===r)&&(!q||[p.name,p.src,p.key,(p.tags||[]).join(' '),p.bpm].join(' ').toLowerCase().includes(q)));
 $('#packs').innerHTML=list.length?list.map(p=>{const rl=RL[p.rights]||['Unlabeled',''];const ch=Array.isArray(p.chops)?p.chops.slice(0,16):[];
 return `<article class="pack" data-p="${esc(p.id)}"><div class="row" style="justify-content:space-between"><h3>${esc(p.name)}</h3><span class="pill ${rl[1]}">${rl[0]}</span></div>
 <div class="meta">${[p.bpm&&esc(p.bpm)+' BPM',p.key&&esc(p.key),p.src&&esc(p.src)].filter(Boolean).join(' · ')||'&nbsp;'}</div>
 <div class="pads">${ch.map((c,i)=>`<button class="pad" data-c="${esc(c.id)}" style="background:${PADC[i%8]}" aria-label="Play chop ${i+1}">${i+1}<small>${esc(c.d)}s</small></button>`).join('')}</div>
 <div class="meta">${(p.tags||[]).map(t=>'#'+esc(t)).join(' ')}</div>
 <div class="row" style="justify-content:space-between"><span class="meta">by ${esc(who(p.by,p.byName))} · ${new Date(ms(p.at)).toLocaleDateString()}</span><span class="row"><button class="btn sm" data-dl="${esc(p.id)}">Download .zip</button>${(uid&&(p.by===uid||admin))?`<button class="btn alt sm" data-del="${esc(p.id)}">Delete</button>`:''}</span></div></article>`}).join(''):`<div class="empty">${packs.length?'No kits match that search.':'No kits yet. Chop something above and save the first one.'}</div>`}
$('#libQ').addEventListener('input',renderPacks);$('#libR').addEventListener('change',renderPacks);
const getChop=async id=>{if(audioCache[id])return audioCache[id];const s=await getDoc(doc(db,'chopaudio',id));if(!s.exists())throw 0;const d=s.data();const pcm=fromB64(d.b64);return audioCache[id]={pcm,buf:pcmToBuf(pcm,d.sr||SR),sr:d.sr||SR}};
$('#packs').addEventListener('click',async e=>{const pad=e.target.closest('[data-c]'),dl=e.target.closest('[data-dl]'),del=e.target.closest('[data-del]');
 if(pad){flash(pad);try{const c=await getChop(pad.dataset.c);playBuf(c.buf)}catch{toast('That chop couldn’t load')}}
 if(dl){const p=packs.find(x=>x.id===dl.dataset.dl);if(!p)return;dl.disabled=true;dl.textContent='Packing…';
  try{const files=[];for(let i=0;i<p.chops.length;i++){const c=await getChop(p.chops[i].id);files.push({name:`${String(i+1).padStart(2,'0')}.wav`,data:wav(c.pcm,c.sr)})}
   const base=String(p.name).replace(/[^\w\- ]+/g,'').trim().slice(0,40)||'chops';const url=URL.createObjectURL(zip(files));const a=document.createElement('a');a.href=url;a.download=base+'.zip';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);toast('Kit downloaded')}
  catch{toast('Couldn’t build that download')}
  dl.disabled=false;dl.textContent='Download .zip'}
 if(del){const p=packs.find(x=>x.id===del.dataset.del);if(!p)return;if(del.dataset.sure!=='1'){del.dataset.sure='1';del.textContent='Confirm delete';setTimeout(()=>{del.dataset.sure='';del.textContent='Delete'},3000);return}
  try{for(const c of p.chops||[])await deleteDoc(doc(db,'chopaudio',c.id));await deleteDoc(doc(db,'packs',p.id));toast('Kit deleted')}catch{toast('Couldn’t delete that kit')}}});

/* ---------- flips ---------- */
const ST={'Cleared':'ok','Pre-cleared source':'ok','Clearance in progress':'warn','Not cleared — practice only':'red'};
$('#flipForm').addEventListener('submit',async e=>{e.preventDefault();const m=$('#pMsg');if(!me){needSignIn(m);return}
 const link=$('#pLink').value.trim();if(link&&!safeUrl(link)){m.textContent='Links need to start with https://';return}
 const d={title:$('#pTitle').value.trim().slice(0,80),link:link.slice(0,300),sample:$('#pSample').value.trim().slice(0,120),type:$('#pType').value,bpm:$('#pBpm').value.trim().slice(0,24),status:$('#pStatus').value,rights:$('#pRights').value.trim().slice(0,600),how:$('#pHow').value.trim().slice(0,800),by:uid,byName:(me.displayName||'').slice(0,60),at:serverTimestamp()};
 if(!d.title||!d.sample){m.textContent='Track and sample are required.';return}
 try{await addDoc(collection(db,'flips'),d);$('#flipForm').reset();m.textContent='';toast('Flip posted')}catch(err){console.error(err);m.textContent='Couldn’t post ('+(err?.code||'error')+').'}});
function renderFlips(){if(!fbOk)return;const q=$('#flipQ').value.toLowerCase().trim();
 const cnt={},mine={};for(const p of props){cnt[p.flipId]=(cnt[p.flipId]||0)+1;if(p.uid===uid)mine[p.flipId]=1}
 let list=flips.filter(f=>!q||[f.title,f.sample,f.rights,f.how,f.type].join(' ').toLowerCase().includes(q));
 if($('#flipSort').value==='props')list=list.slice().sort((a,b)=>(cnt[b.id]||0)-(cnt[a.id]||0));
 $('#flipList').innerHTML=list.length?list.map(f=>{const u=safeUrl(f.link);return `<article class="flip"><div class="top"><h3 style="margin:0">${u?`<a href="${esc(u)}" target="_blank" rel="noopener">${esc(f.title)}</a>`:esc(f.title)}</h3><span class="pill ${ST[f.status]||''}">${esc(f.status)}</span></div>
 <div class="note">${esc(f.type)} of <b>${esc(f.sample)}</b>${f.bpm?' · '+esc(f.bpm):''}</div>
 ${f.how?`<p style="margin:0">${esc(f.how)}</p>`:''}${f.rights?`<div class="status"><b>Rights notes:</b> ${esc(f.rights)}</div>`:''}
 <div class="row" style="justify-content:space-between"><span class="note">by ${esc(who(f.by,f.byName))} · ${new Date(ms(f.at)).toLocaleDateString()}</span><span class="row"><button class="btn ${mine[f.id]?'':'alt'} sm" data-prop="${esc(f.id)}" aria-pressed="${!!mine[f.id]}">Props ${cnt[f.id]||0}</button>${(uid&&(f.by===uid||admin))?`<button class="btn alt sm" data-fdel="${esc(f.id)}">Delete</button>`:''}</span></div></article>`}).join(''):`<div class="empty">${flips.length?'No flips match that search.':'No flips yet — post the first one.'}</div>`}
$('#flipQ').addEventListener('input',renderFlips);$('#flipSort').addEventListener('change',renderFlips);
$('#flipList').addEventListener('click',async e=>{const p=e.target.closest('[data-prop]'),d=e.target.closest('[data-fdel]');
 if(p){if(!me){toast('Sign in to give props');return}const fid=p.dataset.prop,ref=doc(db,'props',`${fid}_${uid}`);p.disabled=true;
  try{p.getAttribute('aria-pressed')==='true'?await deleteDoc(ref):await setDoc(ref,{flipId:fid,uid})}catch{toast('Couldn’t give props')}p.disabled=false}
 if(d){if(d.dataset.sure!=='1'){d.dataset.sure='1';d.textContent='Confirm delete';setTimeout(()=>{d.dataset.sure='';d.textContent='Delete'},3000);return}
  try{const fid=d.dataset.fdel;for(const pr of props.filter(x=>x.flipId===fid&&x.uid===uid))await deleteDoc(doc(db,'props',pr.id));await deleteDoc(doc(db,'flips',fid));toast('Flip deleted')}catch{toast('Couldn’t delete')}}});

/* ---------- community notes in finder ---------- */
function renderNotes(){const el=$('#commNotes');if(!el)return;const s=$('#fSong').value.toLowerCase().trim(),a=$('#fArtist').value.toLowerCase().trim();if(!s&&!a){el.innerHTML='';return}
 const hit=t=>{t=String(t||'').toLowerCase();return(s&&t.includes(s))||(a&&t.includes(a))};
 const fl=flips.filter(f=>hit(f.sample)&&f.rights).slice(0,5);
 el.innerHTML=fl.length?fl.map(f=>`<div class="status" style="margin-bottom:8px"><span class="pill ${ST[f.status]||''}">${esc(f.status)}</span> <b>${esc(f.sample)}</b><br>${esc(f.rights)}</div>`).join(''):`<p class="note">No one has shared rights notes for this sample yet. If you clear it, post your flip with notes so the next producer knows who to call.</p>`}
