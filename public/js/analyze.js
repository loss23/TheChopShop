// In-browser tempo + key estimation from decoded audio (mono Float32Array).
// Tempo: onset-novelty autocorrelation. Key: chroma (FFT) correlated with Krumhansl–Schmuckler profiles.
const NAMES=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const MAJ=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],MIN=[6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17];

export async function toMono(buf,sr=11025,maxSec=60){
  const len=Math.min(buf.duration,maxSec),oc=new OfflineAudioContext(1,Math.max(1,Math.round(len*sr)),sr);
  const s=oc.createBufferSource();s.buffer=buf;s.connect(oc.destination);s.start(0,0,len);return (await oc.startRendering()).getChannelData(0);
}
export function tempo(x,sr){
  const hop=Math.round(sr*0.01),n=Math.floor(x.length/hop);if(n<200)return null;const le=new Float32Array(n);
  for(let k=0;k<n;k++){let e=0;const s=k*hop;for(let i=s+1;i<s+hop;i++){const d=x[i]-x[i-1];e+=d*d}le[k]=Math.log(1e-9+e)}
  const nov=new Float32Array(n);let mean=0;for(let k=1;k<n;k++){nov[k]=Math.max(0,le[k]-le[k-1]);mean+=nov[k]}mean/=n;
  const ht=hop/sr,lo=Math.round(60/180/ht),hi=Math.round(60/60/ht);let best=0,bl=0;
  for(let l=lo;l<=hi;l++){let r=0;for(let k=0;k+l<n;k++)r+=(nov[k]-mean)*(nov[k+l]-mean);r/=(n-l);if(r>best){best=r;bl=l}}
  if(!bl)return null;let bpm=60/(bl*ht);while(bpm<75)bpm*=2;while(bpm>165)bpm/=2;return Math.round(bpm);
}
function fft(re,im){const n=re.length;for(let i=1,j=0;i<n;i++){let b=n>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]]}}
  for(let len=2;len<=n;len<<=1){const a=-2*Math.PI/len,wr=Math.cos(a),wi=Math.sin(a);for(let i=0;i<n;i+=len){let cr=1,ci=0;for(let j=0;j<len/2;j++){const ur=re[i+j],ui=im[i+j],vr=re[i+j+len/2]*cr-im[i+j+len/2]*ci,vi=re[i+j+len/2]*ci+im[i+j+len/2]*cr;re[i+j]=ur+vr;im[i+j]=ui+vi;re[i+j+len/2]=ur-vr;im[i+j+len/2]=ui-vi;const t=cr*wr-ci*wi;ci=cr*wi+ci*wr;cr=t}}}}
export function key(x,sr){
  const N=4096,hop=2048,chroma=new Float64Array(12),win=new Float32Array(N);for(let i=0;i<N;i++)win[i]=0.5-0.5*Math.cos(2*Math.PI*i/N);
  const bins=[];for(let b=1;b<N/2;b++){const f=b*sr/N;if(f<60||f>2000)continue;bins.push([b,((Math.round(12*Math.log2(f/440))%12)+12+9)%12])}
  let frames=0;for(let s=0;s+N<=x.length;s+=hop){const re=new Float32Array(N),im=new Float32Array(N);let en=0;for(let i=0;i<N;i++){re[i]=x[s+i]*win[i];en+=re[i]*re[i]}if(en<1e-4)continue;fft(re,im);const c=new Float64Array(12);for(const [b,pc] of bins)c[pc]+=Math.sqrt(re[b]*re[b]+im[b]*im[b]);const m=Math.max(...c)||1;for(let p=0;p<12;p++)chroma[p]+=c[p]/m;frames++}
  if(frames<8)return null;
  const corr=(prof,rot)=>{let ma=0,mb=0;for(let i=0;i<12;i++){ma+=prof[i];mb+=chroma[(i+rot)%12]}ma/=12;mb/=12;let num=0,da=0,db=0;for(let i=0;i<12;i++){const a=prof[i]-ma,b=chroma[(i+rot)%12]-mb;num+=a*b;da+=a*a;db+=b*b}return num/Math.sqrt(da*db||1)};
  const all=[];for(let r=0;r<12;r++){all.push({k:`${NAMES[r]} major`,c:corr(MAJ,r)});all.push({k:`${NAMES[r]} minor`,c:corr(MIN,r)})}
  all.sort((a,b)=>b.c-a.c);return {key:all[0].k,confidence:Math.max(0,Math.min(1,(all[0].c-all[1].c)*6+all[0].c*.5))};
}
export async function analyze(audioBuffer){const sr=11025,x=await toMono(audioBuffer,sr);return {bpm:tempo(x,sr),...(key(x,sr)||{key:null,confidence:0})}}
