// Chop Shop starter kits: royalty-free sample chop kits shipped with the site (public/kits/, rendered by
// tools/chopkits.py). Ids start with "cs-" so they can't clash with library kit ids. Files are FLAC: lossless
// with no encoder delay, so chops land exactly on the step.
import { ac, floatToPCM } from './audio.js?v=20261201l';

const VER = 1;
let manifest = null;
export const isStarter = id => /^cs-[a-z0-9-]{2,30}$/.test(String(id || ''));
export function starterKits() {
  if (!manifest) manifest = fetch(`kits/kits.json?v=${VER}`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(j => j.kits || []).catch(e => { manifest = null; throw e; });
  return manifest;
}
export async function starterKit(id) { return (await starterKits()).find(k => k.id === id) || null; }
const bufs = new Map();
// one chop as an AudioBuffer (cached)
export async function starterChop(kitId, i) {
  const key = `${kitId}/${i}`;
  if (!bufs.has(key)) bufs.set(key, (async () => {
    const k = await starterKit(kitId); const c = k && k.chops[i]; if (!c) throw new Error('no such chop');
    const r = await fetch(`kits/${kitId}/${c.file}?v=${VER}`); if (!r.ok) throw new Error(r.status);
    return ac().decodeAudioData(await r.arrayBuffer());
  })().catch(e => { bufs.delete(key); throw e; }));
  return bufs.get(key);
}
export async function starterKitBufs(kitId) {
  const k = await starterKit(kitId); if (!k) return [];
  return Promise.all(k.chops.map(async (c, i) => ({ name: c.name, buf: await starterChop(kitId, i) })));
}
// 16-bit mono PCM for WAV export
export const pcmOf = buf => floatToPCM(buf.getChannelData(0));
export const LICENSE = 'Royalty-free: made from scratch for The Chop Shop. Use these sounds in anything you release.';
