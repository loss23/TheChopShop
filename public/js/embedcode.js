// "Embed" buttons: give people iframe code for a player (embed.html) they can paste into a blog, Linktree-style
// page or forum. Types: beat, battleentry, listing (market preview), kit (library kit), starter (starter kit).
import { esc, toast, modal } from './core.js?v=20261201l';

export const embedUrl = (type, id) => new URL(`embed.html?t=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`, location.href).href;
export const embedBtn = (type, id, title = '') => `<button type="button" class="btn ghost sm" data-embed="${esc(type)}" data-embed-id="${esc(id)}" data-embed-title="${esc(String(title).slice(0, 80))}" title="Get code to put this player on another site">&lt;/&gt; Embed</button>`;
const HEIGHT = { kit: 168, starter: 168 };

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-embed]'); if (!b) return;
  const type = b.dataset.embed, id = b.dataset.embedId, url = embedUrl(type, id), h = HEIGHT[type] || 132;
  const code = `<iframe src="${url}" width="100%" height="${h}" style="border:0;border-radius:14px;max-width:640px" title="${esc(b.dataset.embedTitle || 'The Chop Shop player')}" loading="lazy" allow="autoplay"></iframe>`;
  const f = document.createElement('div'); f.className = 'pform';
  f.innerHTML = `<p class="note" style="margin:0">Paste this into any site that allows iframes (blogs, Notion, Squarespace, Wix…). The player streams from The Chop Shop and links back here.</p>
    <textarea class="embedcode" rows="4" readonly>${esc(code)}</textarea>
    <div class="row"><button type="button" class="btn sm" data-copy-embed>Copy code</button><button type="button" class="btn alt sm" data-copy-link>Copy link</button><a class="btn ghost sm" href="${esc(url)}" target="_blank" rel="noopener">Open player ↗</a></div>
    <div class="embedprev"><iframe src="${esc(url)}" width="100%" height="${h}" style="border:0;border-radius:14px" title="Preview" loading="lazy"></iframe></div>`;
  f.addEventListener('click', async ev => {
    const c = ev.target.closest('[data-copy-embed],[data-copy-link]'); if (!c) return;
    try { await navigator.clipboard.writeText(c.dataset.copyLink !== undefined ? url : code); toast('Copied'); } catch { f.querySelector('textarea').select(); toast('Press Ctrl+C to copy'); }
  });
  f.querySelector('textarea').addEventListener('focus', ev => ev.target.select());
  await modal({ title: 'Embed this player', body: f, ok: 'Done', cancel: false });
});
