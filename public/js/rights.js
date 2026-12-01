// Rights-holder directory shared by Find owners and Crate digging.
export const DIR=[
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
export const matchDir=s=>{s=s.toLowerCase().trim();if(s.length<3)return[];return DIR.filter(d=>d.a.some(a=>s.includes(a)||(a.length>=4&&a.includes(s)))||d.n.toLowerCase().includes(s))};
// US public-domain cut-offs: sound recordings are protected for 100 years, other works for 95 (both end on Jan 1).
export const PD_RECORDING_YEAR=new Date().getUTCFullYear()-101; // e.g. 2026 → recordings from 1925 and earlier
export const PD_WORK_YEAR=new Date().getUTCFullYear()-96;       // e.g. 2026 → compositions published 1930 and earlier
