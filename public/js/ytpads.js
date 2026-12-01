// YouTube chopper: chop a record inside YouTube's official embedded player, Samplette-style.
// Cues are timestamps: pads jump the player to them. The audio stays on YouTube — nothing is downloaded or recorded.
import { esc, toast, copy } from './core.js?v=20261201g';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', 'q', 'w', 'e', 'r', 't', 'y', 'u', 'i'];
const PADC = ['#e2621b', '#e8a628', '#c84a17', '#9aa33e', '#d9822b', '#c9a27a', '#e5c062', '#b4431a'];
export const ytId = s => (String(s || '').trim().match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/) || String(s || '').trim().match(/^([\w-]{11})$/) || [])[1] || '';

let apiReady = null;
function loadApi() {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (apiReady) return apiReady;
  apiReady = new Promise((res, rej) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev && prev(); res(); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { apiReady = null; rej(new Error('YouTube player could not load')); };
    document.head.appendChild(s);
  });
  return apiReady;
}

const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
let active = null;

/** Mount the chopper into `box` for YouTube video `id`. Replaces any chopper already on the page. */
export async function mountYT(box, id, { title = '', artist = '' } = {}) {
  if (!box || !/^[\w-]{11}$/.test(id)) return;
  active?.destroy();
  const store = `yt-cues-${id}`;
  let cues = []; try { cues = JSON.parse(localStorage.getItem(store) || '[]'); } catch {}
  cues = Array.from({ length: 16 }, (_, i) => (typeof cues[i] === 'number' ? cues[i] : null));
  const save = () => { try { localStorage.setItem(store, JSON.stringify(cues)); } catch {} };
  let player = null, ready = false, cur = -1, timer = 0, gone = false, taps = [], onKey = null, onKeyUp = null;
  const inst = { destroy() { gone = true; clearInterval(timer); if (onKey) { removeEventListener('keydown', onKey); removeEventListener('keyup', onKeyUp); } try { player && player.destroy(); } catch {} if (active === inst) active = null; } };
  active = inst;
  const pid = 'ytp-' + Math.random().toString(36).slice(2, 8);

  box.innerHTML = `<div class="ytchop">
    <div class="ytwrap"><div id="${pid}"></div></div>
    <div class="ytbar">
      <span class="vt yttime" aria-live="off">0:00.0</span>
      <label class="ytctl">Speed <select data-yt="rate" aria-label="Playback speed"><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1" selected>1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option></select></label>
      <label class="chk sm"><input type="checkbox" data-yt="hold"> Play while held</label>
      <label class="chk sm"><input type="checkbox" data-yt="loop"> Loop the chop</label>
      <button class="btn alt sm" type="button" data-yt="tap" title="Tap along to the beat">Tap tempo</button>
    </div>
    <div class="ytpads" role="group" aria-label="Cue pads">${cues.map((_, i) => `<button type="button" class="ytpad" data-pad="${i}" style="--c:${PADC[i % 8]}"><b>${i + 1}</b><span class="ytcue"></span><kbd>${KEYS[i].toUpperCase()}</kbd></button>`).join('')}</div>
    <p class="note ythelp">Play the video, then tap an empty pad (or press <b>1–8</b>, <b>Q–I</b>) to drop a cue at that moment. Tap a pad with a cue to jump there. <b>Shift</b>+tap moves a cue to now; <b>right-click</b> clears it. The audio plays from YouTube and is never downloaded, so this is for finding and practising chops: clear the sample before you release anything.</p>
    <div class="row"><button class="btn alt sm" type="button" data-yt="spread">Spread 16 cues across the video</button><button class="btn alt sm" type="button" data-yt="clear">Clear cues</button><button class="btn alt sm" type="button" data-yt="copy">Copy chop timestamps</button><button class="btn alt sm" type="button" data-yt="track">Add to clearance tracker</button></div>
  </div>`;
  const $b = s => box.querySelector(s);
  const pads = [...box.querySelectorAll('.ytpad')];
  const paint = () => pads.forEach((p, i) => { p.classList.toggle('set', cues[i] !== null); p.querySelector('.ytcue').textContent = cues[i] === null ? 'empty' : fmt(cues[i]); });
  paint();


  const state = { hold: false, loop: false };
  const chopEnd = i => { const t = cues[i]; const later = cues.filter(c => c !== null && c > t + 0.05).sort((a, b) => a - b); return later.length ? later[0] : Math.min(t + 4, player.getDuration() || t + 4); };

  try { await loadApi(); } catch (e) { box.querySelector('.ytwrap').innerHTML = `<div class="empty">The YouTube player couldn’t load. <a href="https://www.youtube.com/watch?v=${esc(id)}" target="_blank" rel="noopener">Open it on YouTube ↗</a></div>`; return; }
  if (gone) return;
  player = new YT.Player(pid, {
    videoId: id, host: 'https://www.youtube-nocookie.com',
    playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
    events: {
      onReady: () => { ready = true; },
      onError: () => { box.querySelector('.ytwrap').insertAdjacentHTML('afterend', `<p class="note">This video can’t be played here (the uploader may have turned off embedding). <a href="https://www.youtube.com/watch?v=${esc(id)}" target="_blank" rel="noopener">Open it on YouTube ↗</a> or paste a different link.</p>`); },
    },
  });

  const trigger = i => {
    if (!ready) { toast('The player is still loading'); return; }
    const now = player.getCurrentTime() || 0;
    if (cues[i] === null) {
      if (player.getPlayerState() !== YT.PlayerState.PLAYING && now < 0.05) { toast('Play the video first, then tap a pad when you hear the part you want'); return; }
      cues[i] = Math.round(now * 10) / 10; save(); paint(); pads[i].classList.add('hit'); setTimeout(() => pads[i].classList.remove('hit'), 140);
      return;
    }
    cur = i; player.seekTo(cues[i], true); player.playVideo();
    pads.forEach((p, k) => p.classList.toggle('on', k === i));
  };
  const release = i => { if (state.hold && cur === i && ready) player.pauseVideo(); };
  const moveCue = i => { if (!ready) return; cues[i] = Math.round((player.getCurrentTime() || 0) * 10) / 10; save(); paint(); toast(`Pad ${i + 1} moved to ${fmt(cues[i])}`); };

  box.addEventListener('pointerdown', e => {
    const p = e.target.closest('.ytpad'); if (!p || e.button !== 0) return;
    e.preventDefault(); const i = +p.dataset.pad;
    e.shiftKey ? moveCue(i) : trigger(i);
    const up = () => { release(i); removeEventListener('pointerup', up); }; addEventListener('pointerup', up);
  });
  box.addEventListener('contextmenu', e => { const p = e.target.closest('.ytpad'); if (!p) return; e.preventDefault(); cues[+p.dataset.pad] = null; save(); paint(); });
  box.addEventListener('change', e => {
    const k = e.target.dataset.yt;
    if (k === 'rate' && ready) player.setPlaybackRate(+e.target.value);
    if (k === 'hold' || k === 'loop') state[k] = e.target.checked;
  });
  box.addEventListener('click', e => {
    const k = e.target.closest('[data-yt]')?.dataset.yt;
    if (k === 'tap') {
      const t = performance.now(); taps = taps.filter(x => t - x < 3000); taps.push(t);
      if (taps.length >= 4) { const iv = (taps.at(-1) - taps[0]) / (taps.length - 1); e.target.textContent = `${Math.round(60000 / iv)} BPM`; }
      else e.target.textContent = `Tap… ${taps.length}`;
    }
    if (k === 'spread' && ready) { const d = player.getDuration() || 0; if (!d) { toast('Start the video once so the length is known'); return; } cues = cues.map((_, i) => Math.round(d * (i / 16) * 10) / 10); save(); paint(); }
    if (k === 'clear') { cues = cues.map(() => null); save(); paint(); }
    if (k === 'copy' || k === 'track') {
      const set = cues.map((c, i) => c === null ? null : `Pad ${i + 1}: ${fmt(c)}`).filter(Boolean);
      const label = [title, artist].filter(Boolean).join(' — ') || 'YouTube video';
      const text = `${label} (https://youtu.be/${id})\n${set.length ? set.join('\n') : 'No cues set yet'}`;
      if (k === 'copy') copy(text);
      else {
        try { sessionStorage.setItem('cs-new-clearance', JSON.stringify({ title: label.slice(0, 120), notes: `Portions I want to use:\n${text}`.slice(0, 2000) })); } catch {}
        location.href = 'tracker.html?new=1';
      }
    }
  });
  onKey = e => {
    if (!document.body.contains(box)) return;
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable) return;
    const i = KEYS.indexOf(e.key.toLowerCase()); if (i < 0) return;
    e.preventDefault(); e.shiftKey ? moveCue(i) : trigger(i);
  };
  onKeyUp = e => { const i = KEYS.indexOf(e.key.toLowerCase()); if (i >= 0) release(i); };
  addEventListener('keydown', onKey); addEventListener('keyup', onKeyUp);

  timer = setInterval(() => {
    if (!document.body.contains(box)) { inst.destroy(); return; }
    if (!ready) return;
    const t = player.getCurrentTime() || 0;
    $b('.yttime').textContent = `${fmt(t)} / ${fmt(player.getDuration() || 0)}`;
    if (state.loop && cur >= 0 && cues[cur] !== null && player.getPlayerState() === YT.PlayerState.PLAYING && t >= chopEnd(cur)) player.seekTo(cues[cur], true);
  }, 50);

}
