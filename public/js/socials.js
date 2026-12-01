// Social links on profiles. We store only a handle (or ID) per platform and build the real profile URL
// ourselves, so a link can't point somewhere other than the platform it claims to be.
// The same patterns are enforced in firestore.rules (okLinks).
import { esc } from './core.js?v=20261201l';

// id: [label, short tag, pattern for the stored value, url builder, placeholder, hosts accepted when pasting a link, path → value]
const first = p => p.split('/').filter(Boolean)[0] || '';
const an = w => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;
export const PLATFORMS = [
  { id: 'instagram', label: 'Instagram', tag: 'IG', re: /^[a-z0-9._]{1,30}$/, url: h => `https://www.instagram.com/${h}/`, ph: 'yourname', hosts: ['instagram.com'], from: p => first(p).toLowerCase() },
  { id: 'tiktok', label: 'TikTok', tag: 'TT', re: /^[a-z0-9._]{2,24}$/, url: h => `https://www.tiktok.com/@${h}`, ph: 'yourname', hosts: ['tiktok.com'], from: p => first(p).replace(/^@/, '').toLowerCase() },
  { id: 'youtube', label: 'YouTube', tag: 'YT', re: /^(UC[A-Za-z0-9_-]{22}|[A-Za-z0-9._-]{3,30})$/, url: h => h.startsWith('UC') && h.length === 24 ? `https://www.youtube.com/channel/${h}` : `https://www.youtube.com/@${h}`, ph: 'yourchannel', hosts: ['youtube.com', 'm.youtube.com'], from: p => { const s = p.split('/').filter(Boolean); return s[0] === 'channel' ? s[1] || '' : (s[0] || '').replace(/^@/, ''); } },
  { id: 'x', label: 'X (Twitter)', tag: 'X', re: /^[A-Za-z0-9_]{1,15}$/, url: h => `https://x.com/${h}`, ph: 'yourname', hosts: ['x.com', 'twitter.com', 'mobile.twitter.com'], from: first },
  { id: 'soundcloud', label: 'SoundCloud', tag: 'SC', re: /^[a-z0-9_-]{3,25}$/, url: h => `https://soundcloud.com/${h}`, ph: 'yourname', hosts: ['soundcloud.com', 'm.soundcloud.com'], from: p => first(p).toLowerCase() },
  { id: 'spotify', label: 'Spotify', tag: 'SP', re: /^[A-Za-z0-9]{22}$/, url: h => `https://open.spotify.com/artist/${h}`, ph: 'paste your artist link', hosts: ['open.spotify.com'], from: p => { const s = p.split('/').filter(Boolean), i = s.indexOf('artist'); return i >= 0 ? s[i + 1] || '' : ''; }, needLink: true },
  { id: 'applemusic', label: 'Apple Music', tag: 'AM', re: /^[a-z]{2}\/[0-9]{3,15}$/, url: h => `https://music.apple.com/${h.split('/')[0]}/artist/${h.split('/')[1]}`, ph: 'paste your artist link', hosts: ['music.apple.com'], from: p => { const s = p.split('/').filter(Boolean), id = s[s.length - 1]; return s[1] === 'artist' && /^\d+$/.test(id) ? `${s[0]}/${id}` : ''; }, needLink: true },
  { id: 'bandcamp', label: 'Bandcamp', tag: 'BC', re: /^[a-z0-9-]{2,40}$/, url: h => `https://${h}.bandcamp.com/`, ph: 'yourname (from yourname.bandcamp.com)', hosts: ['*.bandcamp.com'], from: (p, host) => host.replace(/\.bandcamp\.com$/, '') },
  { id: 'beatstars', label: 'BeatStars', tag: 'BS', re: /^[a-z0-9_-]{2,40}$/, url: h => `https://www.beatstars.com/${h}`, ph: 'yourname', hosts: ['beatstars.com'], from: p => first(p).toLowerCase() },
  { id: 'twitch', label: 'Twitch', tag: 'TW', re: /^[a-z0-9_]{4,25}$/, url: h => `https://www.twitch.tv/${h}`, ph: 'yourname', hosts: ['twitch.tv', 'm.twitch.tv'], from: p => first(p).toLowerCase() },
  { id: 'discord', label: 'Discord', tag: 'DC', re: /^[a-z0-9_.]{2,32}$/, url: null, ph: 'your username', hosts: [], from: () => '' },
  { id: 'website', label: 'Website', tag: 'WEB', re: /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[^\s"'<>]*)?$/, url: h => h, ph: 'https://yoursite.com', hosts: null, from: null, max: 200 },
];
export const P = Object.fromEntries(PLATFORMS.map(p => [p.id, p]));

// What the user typed (handle, @handle or a pasted profile link) -> { value } or { error }
export function parseLink(id, raw) {
  const p = P[id]; let s = String(raw || '').trim();
  if (!s) return { value: '' };
  if (id === 'website') {
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    s = s.replace(/^http:\/\//i, 'https://');
    try { const u = new URL(s); s = u.origin.toLowerCase() + (u.pathname === '/' ? '' : u.pathname) + u.search; } catch { return { error: 'That doesn’t look like a web address.' }; }
    return s.length <= 200 && p.re.test(s) ? { value: s } : { error: 'Use a normal https:// web address.' };
  }
  const looksLink = /^(https?:\/\/|www\.)/i.test(s) || /^[a-z0-9.-]+\.[a-z]{2,}\//i.test(s) || (id === 'bandcamp' && /\.bandcamp\.com/i.test(s));
  if (id === 'spotify' && /^spotify:artist:/i.test(s)) s = s.split(':')[2] || '';
  else if (looksLink && p.hosts.length) {
    let u; try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch { return { error: 'That link couldn’t be read.' }; }
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const ok = p.hosts.some(h => h.startsWith('*.') ? host.endsWith(h.slice(1)) : host === h);
    if (!ok) return { error: `That isn’t ${an(p.label)} link.` };
    s = p.from(decodeURIComponent(u.pathname), host);
  } else {
    if (p.needLink && !p.re.test(s)) return { error: `Paste the link to your ${p.label} artist page.` };
    s = s.replace(/^@/, '');
    if (id !== 'youtube' && id !== 'x') s = s.toLowerCase();
  }
  return p.re.test(s) ? { value: s } : { error: `That isn’t a valid ${p.label} ${p.needLink ? 'artist link' : 'username'}.` };
}
// stored links -> clean { id: value } with only known, valid entries
export const cleanLinks = l => Object.fromEntries(PLATFORMS.filter(p => l && typeof l[p.id] === 'string' && p.re.test(l[p.id]) && (!p.max || l[p.id].length <= p.max)).map(p => [p.id, l[p.id]]));
const shown = (p, v) => p.id === 'website' ? v.replace(/^https:\/\//, '').replace(/\/$/, '') : p.id === 'spotify' || p.id === 'applemusic' ? 'Artist page' : p.id === 'youtube' && v.startsWith('UC') && v.length === 24 ? 'Channel' : '@' + v;

// chips for a profile page
export function linksHTML(links, { compact = false } = {}) {
  const l = cleanLinks(links); if (!Object.keys(l).length) return '';
  return `<div class="slinks${compact ? ' compact' : ''}">${PLATFORMS.filter(p => l[p.id]).map(p => {
    const inner = `<span class="stag">${p.tag}</span><span class="slabel"><b>${esc(p.label)}</b>${compact ? '' : `<em>${esc(shown(p, l[p.id]))}</em>`}</span>`;
    return p.url
      ? `<a class="slink" href="${esc(p.url(l[p.id]))}" target="_blank" rel="noopener nofollow ugc me" title="${esc(p.label)}: ${esc(shown(p, l[p.id]))}">${inner}<span class="sgo" aria-hidden="true">↗</span></a>`
      : `<button class="slink" type="button" data-copy="${esc(l[p.id])}" title="Copy ${esc(p.label)} username">${inner}<span class="sgo" aria-hidden="true">⧉</span></button>`;
  }).join('')}</div>`;
}
// copy-to-clipboard for platforms without profile URLs (Discord)
document.addEventListener('click', async e => {
  const b = e.target.closest('.slink[data-copy]'); if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy); const em = b.querySelector('em'); const old = em?.textContent; if (em) { em.textContent = 'Copied!'; setTimeout(() => { em.textContent = old; }, 1400); } } catch {}
});

// the editor inside "Edit profile"
export function linksEditor(cur) {
  const l = cleanLinks(cur), box = document.createElement('div'); box.className = 'slinked';
  const filled = PLATFORMS.filter(p => l[p.id]).length;
  box.innerHTML = `<details ${filled ? 'open' : ''}><summary><b>Social links</b> <span class="note">${filled ? `${filled} linked` : 'optional: Instagram, YouTube, SoundCloud and more'}</span></summary>
    <p class="note">Type your username or paste a link to your profile. They show on your profile page as buttons. Links aren’t verified, so only add your own.</p>
    <div class="slgrid">${PLATFORMS.map(p => `<label class="slrow"><span class="stag">${p.tag}</span><span class="slname">${esc(p.label)}</span>
      <input data-sl="${p.id}" value="${esc(l[p.id] ? (p.url && !p.needLink && p.id !== 'website' ? l[p.id] : p.url ? p.url(l[p.id]) : l[p.id]) : '')}" placeholder="${esc(p.ph)}" autocomplete="off" spellcheck="false" maxlength="${p.max || 120}" aria-label="${esc(p.label)}">
      <span class="slok" aria-live="polite"></span></label>`).join('')}</div></details>`;
  const check = inp => { const r = parseLink(inp.dataset.sl, inp.value), ok = inp.parentElement.querySelector('.slok'); inp.classList.toggle('bad', !!r.error); ok.textContent = r.error ? r.error : r.value ? '✓' : ''; ok.classList.toggle('err', !!r.error); return r; };
  box.querySelectorAll('[data-sl]').forEach(inp => { inp.addEventListener('input', () => check(inp)); inp.addEventListener('blur', () => { const r = check(inp); if (r.value && P[inp.dataset.sl].id !== 'website' && !P[inp.dataset.sl].needLink) inp.value = r.value; }); });
  // returns { links } or { error }
  box.read = () => {
    const out = {};
    for (const inp of box.querySelectorAll('[data-sl]')) {
      const r = check(inp);
      if (r.error) { box.querySelector('details').open = true; inp.focus(); return { error: `${P[inp.dataset.sl].label}: ${r.error}` }; }
      if (r.value) out[inp.dataset.sl] = r.value;
    }
    return { links: out };
  };
  return box;
}
