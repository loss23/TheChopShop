// Embeddable player (embed.html?t=<type>&id=<id>): battle entries, market previews, saved beats (rendered from
// their pattern), library kits and starter kits. Audio loads only when someone presses play, to save reads.
import { db, fbOk, doc, getDoc } from './fb.js?v=20261201m';
import { ac, getChop, fromB64 } from './audio.js?v=20261201m';
import { KIT, DEFAULT_KIT } from './drumkits.js?v=20261201m';
import { starterKit, starterChop, isStarter } from './starterkits.js?v=20261201m';
import { decodeRow, blankRow, songOf, renderSeq } from './beatengine.js?v=20261201m';

const qs = new URLSearchParams(location.search), type = qs.get('t'), id = (qs.get('id') || '').slice(0, 80), app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PADC = ['#e8a628', '#e3874a', '#d9603a', '#9fb46a', '#f1e6cf', '#d98a3a', '#c9a27a', '#e8c86a'];
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const fail = msg => { app.className = 'err'; app.innerHTML = `${esc(msg)} <a class="brand" href="./">The Chop Shop ↗</a>`; };
// the producer's @username (one read), falling back to their display name
async function handleOf(by, name) { try { const u = await getDoc(doc(db, 'users', by)); if (u.exists() && u.data().username) return '@' + u.data().username; } catch {} return name ? String(name).slice(0, 40) : 'a producer'; }
async function pcmParts(coll, base, parts, sr) {
  const snaps = await Promise.all(Array.from({ length: Math.min(8, +parts || 1) }, (_, i) => getDoc(doc(db, coll, `${base}-${i}`))));
  const arrs = snaps.filter(s => s.exists()).map(s => fromB64(s.data().b64)), n = arrs.reduce((a, x) => a + x.length, 0);
  if (!n) throw new Error('no audio');
  const b = ac().createBuffer(1, n, sr), d = b.getChannelData(0); let o = 0;
  for (const a of arrs) { for (let i = 0; i < a.length; i++) d[o + i] = a[i] / 32768; o += a.length; }
  return b;
}

// ---------- single-track player ----------
function trackPlayer({ title, sub, link, dur, load }) {
  const N = 64; let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const fake = Array.from({ length: N }, () => { h = Math.imul(h ^ (h >>> 13), 1274126177); return 0.25 + ((h >>> 0) % 1000) / 1000 * 0.6; });
  app.className = 'pl';
  app.innerHTML = `<button class="play" id="pb" type="button" aria-label="Play ${esc(title)}">▶</button>
    <div class="top"><div class="ti"><b>${esc(title)}</b><span>${sub}</span></div><a class="brand" href="${esc(link)}">THE CHOP SHOP ↗</a></div>
    <div><div class="wave" id="wv" aria-hidden="true">${fake.map(v => `<i style="height:${Math.round(v * 100)}%"></i>`).join('')}</div><div class="meta"><span id="tm">0:00</span><span id="du">${dur ? fmt(dur) : ''}</span></div></div>`;
  const pb = document.getElementById('pb'), bars = [...document.querySelectorAll('#wv i')];
  let buf = null, srcN = null, t0 = 0, off = 0, raf = 0;
  const pos = () => srcN ? Math.min(buf.duration, off + ac().currentTime - t0) : off;
  const paint = () => { const p = buf ? pos() / buf.duration : 0, k = Math.round(p * N); bars.forEach((b, i) => b.classList.toggle('done', i < k)); document.getElementById('tm').textContent = fmt(pos()); if (srcN) raf = requestAnimationFrame(paint); };
  const stop = (keep = true) => { if (srcN) { off = keep ? pos() : 0; try { srcN.onended = null; srcN.stop(); } catch {} srcN = null; } pb.textContent = '▶'; cancelAnimationFrame(raf); paint(); };
  const start = at => { const c = ac(); c.resume && c.resume(); stop(); off = at >= buf.duration - 0.05 ? 0 : at; srcN = c.createBufferSource(); srcN.buffer = buf; srcN.connect(c.destination); srcN.start(0, off); t0 = c.currentTime; srcN.onended = () => { srcN = null; off = 0; pb.textContent = '▶'; paint(); }; pb.textContent = '❚❚'; paint(); };
  async function ensure() {
    if (buf) return true; pb.disabled = true; pb.textContent = '…';
    try {
      buf = await load(); document.getElementById('du').textContent = fmt(buf.duration);
      const d = buf.getChannelData(0), step = Math.floor(d.length / N); let mx = 1e-6; const pk = bars.map((_, i) => { let p = 0; for (let j = i * step; j < (i + 1) * step; j += 16) p = Math.max(p, Math.abs(d[j])); mx = Math.max(mx, p); return p; });
      bars.forEach((b, i) => { b.style.height = Math.max(6, pk[i] / mx * 100) + '%'; });
      return true;
    } catch (e) { console.error(e); pb.textContent = '!'; pb.title = 'Couldn’t load the audio'; return false; } finally { pb.disabled = false; }
  }
  pb.onclick = async () => { if (srcN) { stop(); return; } if (await ensure()) start(off); };
  document.getElementById('wv').onclick = async e => { if (!(await ensure())) return; const r = e.currentTarget.getBoundingClientRect(); start((e.clientX - r.left) / r.width * buf.duration); };
  addEventListener('keydown', e => { if (e.code === 'Space') { e.preventDefault(); pb.click(); } });
}

// ---------- pad player (kits) ----------
function padPlayer({ title, sub, link, chops, load }) {
  app.className = 'pl pads';
  app.innerHTML = `<div class="top"><div class="ti"><b>${esc(title)}</b><span>${sub}</span></div><a class="brand" href="${esc(link)}">THE CHOP SHOP ↗</a></div>
    <div class="padgrid">${chops.map((c, i) => `<button class="pad" type="button" data-i="${i}" style="--pc:${PADC[i % 8]}" title="${esc(c)}"><b>${i + 1}</b><span>${esc(c)}</span></button>`).join('')}</div>`;
  const cache = new Map();
  app.querySelector('.padgrid').addEventListener('pointerdown', async e => {
    const p = e.target.closest('.pad'); if (!p) return; e.preventDefault(); const i = +p.dataset.i;
    p.classList.add('hit'); setTimeout(() => p.classList.remove('hit'), 140);
    try { if (!cache.has(i)) cache.set(i, load(i)); const b = await cache.get(i), c = ac(); c.resume && c.resume(); const s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(); }
    catch (err) { console.error(err); cache.delete(i); }
  });
}

// ---------- types ----------
async function main() {
  if (!type || !id) return fail('This player link is missing its sound.');
  if (type === 'starter') {
    if (!isStarter(id)) return fail('Unknown kit.');
    const k = await starterKit(id); if (!k) return fail('That kit doesn’t exist.');
    return padPlayer({ title: k.name, sub: `${esc(k.key)} · ${k.chops.length} chops · royalty-free starter kit`, link: 'library.html#starter', chops: k.chops.map(c => c.name), load: i => starterChop(id, i) });
  }
  if (!fbOk) return fail('This copy of The Chop Shop isn’t connected to its database.');
  if (type === 'kit') {
    const s = await getDoc(doc(db, 'packs', id)); if (!s.exists()) return fail('That kit was removed.');
    const p = s.data(), ch = (p.chops || []).slice(0, 16);
    return padPlayer({ title: p.name, sub: [esc(await handleOf(p.by, p.byName)), p.bpm && `${esc(p.bpm)} BPM`, p.key && esc(p.key)].filter(Boolean).join(' · '), link: `library.html?q=${encodeURIComponent(p.name)}#browse`, chops: ch.map((c, i) => `Chop ${i + 1}`), load: async i => (await getChop(ch[i].id)).buf });
  }
  if (type === 'battleentry') {
    const s = await getDoc(doc(db, 'battleentries', id)); if (!s.exists()) return fail('That battle entry was removed.');
    const e = s.data(); let bt = null; try { const b = await getDoc(doc(db, 'battles', e.battle)); bt = b.exists() ? b.data() : null; } catch {}
    const blind = bt && bt.blind && Date.now() >= bt.entryEnd && Date.now() < bt.voteEnd, hidden = bt && Date.now() < bt.entryEnd;
    if (hidden) return fail('Entries stay hidden until voting opens.');
    return trackPlayer({ title: e.title, sub: `${blind ? 'Name hidden until voting ends' : esc(await handleOf(e.by, e.byName))}${bt ? ` · ${esc(bt.title)}` : ''} · beat battle`, link: `battles.html?b=${encodeURIComponent(e.battle)}`, dur: e.dur, load: () => pcmParts('battleaudio', id, e.parts, 22050) });
  }
  if (type === 'listing') {
    const s = await getDoc(doc(db, 'listings', id)); if (!s.exists()) return fail('That listing was removed.');
    const l = s.data();
    return trackPlayer({ title: l.title, sub: `${esc(await handleOf(l.by, l.byName))}${l.bpm ? ` · ${esc(l.bpm)} BPM` : ''}${l.key ? ` · ${esc(l.key)}` : ''} · ${l.status === 'sold' ? 'sold' : 'for sale'} on the beat market`, link: `market.html#L-${encodeURIComponent(id)}`, dur: l.dur, load: () => pcmParts('listingaudio', id, l.parts, 22050) });
  }
  if (type === 'beat') {
    const s = await getDoc(doc(db, 'beats', id)); if (!s.exists()) return fail('That beat was removed.');
    const b = s.data(), drums = KIT[b.drums] ? b.drums : DEFAULT_KIT, sg = songOf(b.song), seq = sg && sg.length > 1 ? sg : [0, 0, 0, 0];
    return trackPlayer({ title: b.name, sub: `${esc(await handleOf(b.by, b.byName))} · ${esc(b.bpm)} BPM · ${esc(KIT[drums].name)} drums${b.remixOf ? ' · remix' : ''}`, link: `beats.html?beat=${encodeURIComponent(id)}`, dur: 0, load: async () => {
      const pat = b.pattern || {}, rows = KIT[drums].rows.map(d => ({ id: d.id, kind: 'drum', vol: b.vols?.[d.id] ?? 0.8, mute: false, p: pat[d.id] ? decodeRow(pat[d.id]) : blankRow() }));
      if (b.kit) {   // chop rows c0..c7 from a starter or library kit
        let bufs = [];
        if (isStarter(b.kit)) { const k = await starterKit(b.kit); bufs = k ? await Promise.all(k.chops.slice(0, 8).map((_, i) => starterChop(b.kit, i))) : []; }
        else { const p = await getDoc(doc(db, 'packs', b.kit)); if (p.exists()) bufs = await Promise.all((p.data().chops || []).slice(0, 8).map(async c => { try { return (await getChop(c.id)).buf; } catch { return null; } })); }
        bufs.forEach((buf, i) => { const rid = 'c' + i; if (buf && pat[rid]) rows.push({ id: rid, kind: 'chop', buf, vol: b.vols?.[rid] ?? 0.85, mute: false, p: decodeRow(pat[rid]) }); });
      }
      return renderSeq({ rows, seq, bpm: +b.bpm || 90, swing: +b.swing || 0, drumKit: drums, sr: 44100 });
    } });
  }
  fail('Unknown player type.');
}
main().catch(e => { console.error(e); fail('This player couldn’t load.'); });
