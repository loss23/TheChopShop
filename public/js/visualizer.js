// Visualizer: animate a beat in the site's retro style and record it as a video, all in the browser.
// Audio → AnalyserNode drives a canvas; canvas.captureStream + the audio go into MediaRecorder.
import { $, toast, download } from './core.js?v=20261201n';
import { state, onUser } from './fb.js?v=20261201n';
import { myProfile, onProfiles } from './profiles.js?v=20261201n';

const PAL = {
  light: { bg: '#f4ecdc', bg2: '#fbf6ec', ink: '#2a1a10', mute: '#7b6552', line: 'rgba(42,26,16,.14)' },
  dark: { bg: '#21140b', bg2: '#2d1b10', ink: '#fff8ec', mute: '#c9b393', line: 'rgba(255,248,236,.12)' },
};
const STRIPE = ['#e9a92a', '#e2581b', '#c24a18', '#7e3412'];
const SIZES = { square: [1080, 1080], vertical: [1080, 1920], wide: [1920, 1080] };

const cv = $('#viz'), g = cv.getContext('2d');
const opt = { style: 'sunset', size: 'square', theme: 'light', fx: true, punch: false, split: false, glow: false };
let actx = null, buf = null, src = null, analyser = null, out = null, dest = null, gainOut = null;
let playing = false, startAt = 0, offset = 0, rot = 0, cover = null, recorder = null, recEnd = 0, recStart = 0;
let freq = new Uint8Array(1024), wave = new Uint8Array(2048), bass = 0, level = 0, fileName = '';

// ---------- audio ----------
const ac = () => {
  if (actx) return actx;
  actx = new (window.AudioContext || window.webkitAudioContext)();
  analyser = actx.createAnalyser(); analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.8;
  freq = new Uint8Array(analyser.frequencyBinCount); wave = new Uint8Array(analyser.fftSize);
  out = actx.createGain(); gainOut = actx.createGain(); dest = actx.createMediaStreamDestination();
  analyser.connect(out); out.connect(gainOut).connect(actx.destination); out.connect(dest);
  return actx;
};
const now = () => playing ? offset + (actx.currentTime - startAt) : offset;
const dur = () => buf ? buf.duration : 0;
function play(from = now()) {
  if (!buf) return;
  stopSource();
  const c = ac(); c.resume && c.resume();
  if (from >= dur() - 0.05) from = 0;
  src = c.createBufferSource(); src.buffer = buf; src.connect(analyser);
  src.onended = () => { if (src && playing && now() >= dur() - 0.1) { playing = false; offset = 0; ui(); if (recorder) stopRec(); } };
  src.start(0, from); startAt = c.currentTime; offset = from; playing = true; ui();
}
function pause() { if (!playing) return; offset = now(); stopSource(); playing = false; ui(); }
function stopSource() { if (src) { src.onended = null; try { src.stop(); } catch {} src.disconnect(); src = null; } }

async function load(file) {
  if (!file) return;
  if (!/^audio\//.test(file.type) && !/\.(wav|mp3|aiff?|flac|m4a|ogg)$/i.test(file.name)) { toast('Choose an audio file'); return; }
  $('#vDrop').innerHTML = '<b>Decoding…</b>';
  try {
    pause(); buf = await ac().decodeAudioData(await file.arrayBuffer()); offset = 0;
    fileName = file.name.replace(/\.[^.]+$/, '');
    if (!$('#vTitle').value) $('#vTitle').value = fileName.slice(0, 60);
    $('#vDrop').innerHTML = `<b>${esc(file.name.slice(0, 50))}</b> · ${fmt(buf.duration)}<br><span class="note">Click or drop to change the track</span>`;
    ['#vPlay', '#vSeek', '#vRec'].forEach(s => { $(s).disabled = false; });
    play(0);
  } catch (e) { console.error(e); buf = null; $('#vDrop').innerHTML = '<b>Couldn’t decode that file.</b> Try WAV or MP3.'; }
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// ---------- drawing ----------
function analyse() {
  if (analyser && playing) { analyser.getByteFrequencyData(freq); analyser.getByteTimeDomainData(wave); }
  else { for (let i = 0; i < freq.length; i++) freq[i] *= 0.9; for (let i = 0; i < wave.length; i++) wave[i] = 128 + (wave[i] - 128) * 0.85; }
  let b = 0; for (let i = 2; i < 12; i++) b += freq[i]; b /= 10 * 255;
  let l = 0; for (let i = 0; i < 300; i++) l += freq[i]; l /= 300 * 255;
  bass += (b - bass) * 0.35; level += (l - level) * 0.25;
  // a "hit": bass jumps clearly above its recent average (drives ripples and punch)
  // a kick shows up as a sudden jump in the low end from one frame to the next, even over a bassline
  bassAvg += (b - bassAvg) * 0.05;
  const t = performance.now();
  hit = playing && b > 0.2 && b - prevB > Math.max(0.05, b * 0.08) && t - lastHit > 180;
  prevB = b;
  if (hit) lastHit = t;
  hitGlow = hit ? 1 : hitGlow * 0.9;
}
let bassAvg = 0, prevB = 0, hit = false, lastHit = 0, hitGlow = 0;
// log-spaced bands so bass and treble both get room
function bands(n) {
  const outB = new Array(n), max = freq.length * 0.7;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(Math.pow(max, i / n)), z = Math.max(a + 1, Math.floor(Math.pow(max, (i + 1) / n)));
    let s = 0; for (let k = a; k < z; k++) s += freq[k]; outB[i] = s / (z - a) / 255;
  }
  return outB;
}
const font = (px, family) => `${family === 'mono' ? '' : '400 '}${px}px ${family === 'mono' ? 'VT323, ui-monospace, monospace' : family === 'sans' ? '700 Work Sans, system-ui, sans-serif' : 'Shrikhand, Georgia, serif'}`;

function fitText(text, maxW, px, family) {
  g.font = font(px, family);
  while (px > 18 && g.measureText(text).width > maxW) { px -= 2; g.font = font(px, family); }
  return px;
}

function drawTitle(P, W, H, x, y, align = 'left', maxW = W * 0.84) {
  const title = $('#vTitle').value.trim() || 'Untitled beat', artist = $('#vArtist').value.trim();
  const u = Math.min(W, H) / 1080;
  g.textAlign = align; g.textBaseline = 'alphabetic';
  const px = fitText(title, maxW, 96 * u, 'display');
  const jitter = opt.fx && playing ? bass * 6 * u : 0;
  g.font = font(px, 'display');
  g.fillStyle = STRIPE[0]; g.fillText(title, x + 4 * u + jitter, y + 4 * u);
  g.fillStyle = STRIPE[1]; g.fillText(title, x + 8 * u + jitter, y + 8 * u);
  g.fillStyle = P.ink; g.fillText(title, x, y);
  if (artist) { g.font = font(46 * u, 'mono'); g.fillStyle = P.mute; g.fillText(artist.toUpperCase(), x, y + 58 * u); }
}

function stripeBars(W, H, x0, x1, base, maxH, n) {
  const b = bands(n), bw = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const h = Math.max(4, Math.pow(b[i], 1.4) * maxH);
    for (let k = 0; k < 4; k++) {
      g.fillStyle = STRIPE[k];
      const seg = h / 4;
      g.fillRect(x0 + i * bw + bw * 0.12, base - h + k * seg, bw * 0.76, seg + 0.5);
    }
  }
}

const STYLES = {
  sunset(P, W, H) {
    const u = Math.min(W, H) / 1080, cx = W / 2, cy = H * (H > W ? 0.5 : 0.62);
    g.fillStyle = P.bg; g.fillRect(0, 0, W, H);
    const R = Math.min(W, H) * 0.36;
    for (let k = 0; k < 4; k++) {
      const th = (40 + bass * 46) * u, r = R - k * (th + 10 * u);
      g.beginPath(); g.arc(cx, cy, Math.max(10, r), Math.PI, 0); g.lineWidth = th; g.strokeStyle = STRIPE[k]; g.stroke();
    }
    g.fillStyle = P.bg; g.fillRect(0, cy + 2, W, H);
    g.fillStyle = P.ink; g.fillRect(0, cy, W, 6 * u);
    stripeBars(W, H, W * 0.06, W * 0.94, H - (H > W ? H * 0.2 : 70 * u), H * 0.22, 48);
    drawTitle(P, W, H, W * 0.07, H > W ? H * 0.16 : 150 * u);
  },
  deck(P, W, H) {
    const u = Math.min(W, H) / 1080, bw = Math.min(W * 0.84, 1500 * u), bh = bw * 0.62, x = (W - bw) / 2, y = (H - bh) / 2 + (H > W ? 60 * u : 40 * u);
    g.fillStyle = P.bg; g.fillRect(0, 0, W, H);
    g.save(); g.translate(0, (bass * 10) * u);
    // cassette shell
    g.fillStyle = '#2a1a10'; rr(x + 10 * u, y + 14 * u, bw, bh, 40 * u); g.fill();
    g.fillStyle = '#3a2717'; rr(x, y, bw, bh, 40 * u); g.fill();
    g.fillStyle = '#fbf6ec'; rr(x + bw * 0.08, y + bh * 0.08, bw * 0.84, bh * 0.36, 16 * u); g.fill();
    for (let k = 0; k < 4; k++) { g.fillStyle = STRIPE[k]; g.fillRect(x + bw * 0.08, y + bh * 0.3 + k * bh * 0.035, bw * 0.84, bh * 0.035); }
    g.font = font(fitText(($('#vTitle').value.trim() || 'Untitled beat'), bw * 0.76, 64 * u, 'display'), 'display'); g.fillStyle = '#2a1a10'; g.textAlign = 'left';
    g.fillText($('#vTitle').value.trim() || 'Untitled beat', x + bw * 0.11, y + bh * 0.24);
    // window with reels + waveform
    const wx = x + bw * 0.22, wy = y + bh * 0.52, ww = bw * 0.56, wh = bh * 0.3;
    g.fillStyle = '#21140b'; rr(wx, wy, ww, wh, wh / 2); g.fill();
    rot += playing ? 0.06 + level * 0.12 : 0;
    for (const rx of [wx + wh / 2, wx + ww - wh / 2]) reel(rx, wy + wh / 2, wh * 0.42, rot);
    g.strokeStyle = STRIPE[1]; g.lineWidth = 4 * u; g.beginPath();
    const lx0 = wx + wh, lx1 = wx + ww - wh;
    for (let i = 0; i <= 120; i++) { const v = (wave[Math.floor(i / 120 * (wave.length - 1))] - 128) / 128; const px = lx0 + (lx1 - lx0) * i / 120, py = wy + wh / 2 + v * wh * 0.42; i ? g.lineTo(px, py) : g.moveTo(px, py); }
    g.stroke();
    g.restore();
    const artist = $('#vArtist').value.trim();
    if (artist) { g.font = font(52 * u, 'mono'); g.fillStyle = P.mute; g.textAlign = 'center'; g.fillText(artist.toUpperCase(), W / 2, y + bh + 110 * u); }
    stripeBars(W, H, W * 0.1, W * 0.9, y - 40 * u, Math.min(180 * u, y - 80 * u), 40);
  },
  vinyl(P, W, H) {
    const u = Math.min(W, H) / 1080, cx = W / 2, cy = H > W ? H * 0.44 : H * 0.42, R = Math.min(W, H) * (H > W ? 0.3 : 0.26);
    g.fillStyle = P.bg; g.fillRect(0, 0, W, H);
    const b = bands(96);
    for (let i = 0; i < 96; i++) {
      const a = i / 96 * Math.PI * 2 - Math.PI / 2, len = 14 * u + Math.pow(b[i], 1.3) * R * 0.55;
      g.strokeStyle = STRIPE[i % 4]; g.lineWidth = 9 * u; g.lineCap = 'round'; g.beginPath();
      g.moveTo(cx + Math.cos(a) * (R + 18 * u), cy + Math.sin(a) * (R + 18 * u)); g.lineTo(cx + Math.cos(a) * (R + 18 * u + len), cy + Math.sin(a) * (R + 18 * u + len)); g.stroke();
    }
    rot += playing ? 0.035 : 0;
    g.save(); g.translate(cx, cy); g.rotate(rot);
    g.fillStyle = '#16100a'; g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 2 * u;
    for (let r = R * 0.42; r < R * 0.97; r += 9 * u) { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 10 * u; g.beginPath(); g.arc(0, 0, R * 0.72, -0.5, 0.2); g.stroke();
    const lr = R * 0.36;
    g.save(); g.beginPath(); g.arc(0, 0, lr, 0, Math.PI * 2); g.clip();
    if (cover) g.drawImage(cover, -lr, -lr, lr * 2, lr * 2);
    else { g.fillStyle = STRIPE[1]; g.fillRect(-lr, -lr, lr * 2, lr * 2); for (let k = 0; k < 4; k++) { g.fillStyle = STRIPE[k]; g.fillRect(-lr, lr * 0.15 + k * lr * 0.16, lr * 2, lr * 0.16); } }
    g.restore();
    g.fillStyle = P.bg; g.beginPath(); g.arc(0, 0, 8 * u, 0, Math.PI * 2); g.fill();
    g.restore();
    drawTitle(P, W, H, W / 2, H > W ? H * 0.8 : H - 90 * u, 'center');
  },
  scope(P, W, H) {
    const u = Math.min(W, H) / 1080;
    g.fillStyle = P.bg; g.fillRect(0, 0, W, H);
    g.strokeStyle = P.line; g.lineWidth = 2 * u;
    for (let x = 0; x <= W; x += 90 * u) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 0; y <= H; y += 90 * u) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    const mid = H * 0.5, amp = H * 0.28;
    for (const [w, c, a] of [[22, STRIPE[0], 0.25], [10, STRIPE[1], 0.6], [4, P.ink === '#fff8ec' ? '#fff8ec' : '#2a1a10', 1]]) {
      g.globalAlpha = a; g.strokeStyle = c; g.lineWidth = w * u; g.lineJoin = 'round'; g.beginPath();
      for (let i = 0; i <= 400; i++) { const v = (wave[Math.floor(i / 400 * (wave.length - 1))] - 128) / 128; const x = W * i / 400, y = mid + v * amp * (0.6 + bass); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    g.globalAlpha = 1;
    drawTitle(P, W, H, W * 0.07, H > W ? H * 0.14 : 140 * u);
    if (cover) { const s = 220 * u; g.drawImage(cover, W - s - 60 * u, H - s - 60 * u, s, s); g.strokeStyle = P.ink; g.lineWidth = 6 * u; g.strokeRect(W - s - 60 * u, H - s - 60 * u, s, s); }
  },
  eq(P, W, H) {
    // 70s hi-fi graphic equalizer: LED blocks with falling peak caps on a wood-grain panel
    const u = Math.min(W, H) / 1080;
    g.fillStyle = P.bg; g.fillRect(0, 0, W, H);
    const pw = W * 0.88, ph = Math.min(H * 0.5, pw * 0.62), px0 = (W - pw) / 2, py0 = H > W ? H * 0.3 : H * 0.28;
    const wood = g.createLinearGradient(0, py0, 0, py0 + ph);
    wood.addColorStop(0, '#6b3a1c'); wood.addColorStop(0.5, '#874b24'); wood.addColorStop(1, '#5a2f16');
    g.fillStyle = '#2a1a10'; rr(px0 + 10 * u, py0 + 14 * u, pw, ph, 28 * u); g.fill();
    g.fillStyle = wood; rr(px0, py0, pw, ph, 28 * u); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 2 * u;
    for (let k = 0; k < 9; k++) { g.beginPath(); const y = py0 + ph * (k + 0.5) / 9; g.moveTo(px0 + 20 * u, y); g.bezierCurveTo(px0 + pw * 0.3, y - 6 * u, px0 + pw * 0.6, y + 8 * u, px0 + pw - 20 * u, y); g.stroke(); }
    const sx = px0 + pw * 0.06, sw = pw * 0.88, sy = py0 + ph * 0.12, sh = ph * 0.76;
    g.fillStyle = '#16100a'; rr(sx, sy, sw, sh, 14 * u); g.fill();
    const n = 20, rows = 14, cw = sw / n, chh = sh / rows, b = bands(n);
    peaks.length = n;
    for (let i = 0; i < n; i++) {
      const lv = Math.min(rows, Math.round(Math.pow(b[i], 1.2) * rows));
      peaks[i] = Math.max((peaks[i] || 0) - 0.15, lv);
      for (let r = 0; r < rows; r++) {
        const on = r < lv, c = r < rows * 0.55 ? STRIPE[0] : r < rows * 0.85 ? STRIPE[1] : '#ff3b1f';
        g.fillStyle = on ? c : 'rgba(255,248,236,.06)';
        g.fillRect(sx + i * cw + cw * 0.14, sy + sh - (r + 1) * chh + chh * 0.18, cw * 0.72, chh * 0.64);
      }
      const pr = Math.min(rows - 1, Math.floor(peaks[i]));
      if (peaks[i] > 0.5) { g.fillStyle = '#fff8ec'; g.fillRect(sx + i * cw + cw * 0.14, sy + sh - (pr + 1) * chh + chh * 0.18, cw * 0.72, chh * 0.64); }
    }
    g.font = font(30 * u, 'mono'); g.fillStyle = 'rgba(255,248,236,.7)'; g.textAlign = 'center';
    ['60', '250', '1K', '4K', '16K'].forEach((t, k) => g.fillText(t, sx + sw * (0.06 + k * 0.22), py0 + ph * 0.96));
    drawTitle(P, W, H, W / 2, H > W ? H * 0.18 : py0 - 80 * u, 'center');
  },
  horizon(P, W, H) {
    // a sun sinking into a moving perspective floor; the sun's slices breathe with the bass
    const u = Math.min(W, H) / 1080, hz = H * (H > W ? 0.52 : 0.56), cx = W / 2;
    const sky = g.createLinearGradient(0, 0, 0, hz);
    sky.addColorStop(0, P.bg); sky.addColorStop(1, opt.theme === 'dark' ? '#4a1f0c' : '#f6d9a8');
    g.fillStyle = sky; g.fillRect(0, 0, W, hz);
    const R = Math.min(W, H) * (0.24 + bass * 0.04);
    g.save(); g.beginPath(); g.arc(cx, hz, R, Math.PI, 0); g.clip();
    const sun = g.createLinearGradient(0, hz - R, 0, hz);
    sun.addColorStop(0, STRIPE[0]); sun.addColorStop(0.6, STRIPE[1]); sun.addColorStop(1, STRIPE[2]);
    g.fillStyle = sun; g.fillRect(cx - R, hz - R, R * 2, R);
    g.fillStyle = sky;
    for (let k = 0; k < 6; k++) { const y = hz - R * 0.08 - k * R * 0.13, th = R * (0.012 + k * 0.012) * (1 + bass); g.fillRect(cx - R, y - th, R * 2, th); }
    g.restore();
    g.fillStyle = opt.theme === 'dark' ? '#170d06' : '#2a1a10'; g.fillRect(0, hz, W, H - hz);
    scroll = (scroll + (playing ? 0.012 + level * 0.03 : 0)) % 1;
    g.strokeStyle = STRIPE[1]; g.lineWidth = 3 * u;
    for (let k = 0; k < 14; k++) { const z = (k + scroll) / 14, y = hz + Math.pow(z, 2.2) * (H - hz); g.globalAlpha = 0.25 + z * 0.75; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    g.globalAlpha = 0.8;
    for (let k = -12; k <= 12; k++) { g.beginPath(); g.moveTo(cx + k * W * 0.02, hz); g.lineTo(cx + k * W * 0.22, H); g.stroke(); }
    g.globalAlpha = 1;
    // mountains of spectrum on the horizon
    const b = bands(40); g.fillStyle = opt.theme === 'dark' ? '#2d1408' : '#7e3412'; g.beginPath(); g.moveTo(0, hz);
    for (let i = 0; i < 40; i++) { const x = W * i / 39, side = Math.abs(i - 19.5) / 19.5; g.lineTo(x, hz - b[i] * H * 0.12 * (0.3 + side)); }
    g.lineTo(W, hz); g.fill();
    drawTitle(P, W, H, W * 0.07, H > W ? H * 0.14 : 130 * u);
  },
  lava(P, W, H) {
    // lava lamp: warm blobs drifting up and down, swelling with the bass
    const u = Math.min(W, H) / 1080;
    g.fillStyle = opt.theme === 'dark' ? '#1b0f08' : '#f3dfc0'; g.fillRect(0, 0, W, H);
    if (!blobs.length) for (let i = 0; i < 9; i++) blobs.push({ x: Math.random(), y: Math.random(), r: 0.05 + Math.random() * 0.06, sp: 0.0006 + Math.random() * 0.0012, ph: Math.random() * 6.28, c: STRIPE[i % 4] });
    const t = performance.now() / 1000;
    g.save(); g.globalCompositeOperation = opt.theme === 'dark' ? 'screen' : 'source-over';
    const b = bands(9);
    for (const [i, o] of blobs.entries()) {
      if (playing) o.ph += o.sp * (1 + level * 6) * 16;
      const x = W * (0.15 + 0.7 * (o.x + 0.06 * Math.sin(t * 0.3 + i))), y = H * (0.5 + 0.38 * Math.sin(o.ph)), r = Math.min(W, H) * o.r * (1 + b[i] * 0.9 + bass * 0.3);
      const grd = g.createRadialGradient(x, y, r * 0.1, x, y, r);
      grd.addColorStop(0, o.c); grd.addColorStop(0.7, o.c); grd.addColorStop(1, o.c + '00');   // fade to the same colour, no dark fringe
      g.fillStyle = grd; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    g.restore();
    drawTitle(P, W, H, W * 0.07, H > W ? H * 0.12 : 130 * u);
  },
  ripple(P, W, H) {
    // every kick sends a ring out from the centre; the core glows with the level
    const u = Math.min(W, H) / 1080, cx = W / 2, cy = H / 2;
    g.fillStyle = P.bg; g.fillRect(0, 0, W, H);
    if (hit) rings.push({ r: 40 * u, c: STRIPE[rings.length % 4], w: (14 + bass * 30) * u });
    const maxR = Math.hypot(W, H) / 2;
    for (const o of rings) { o.r += (8 + level * 18) * u; o.w *= 0.985; }
    while (rings.length && rings[0].r > maxR) rings.shift();
    for (const o of rings) { g.globalAlpha = Math.max(0, 1 - o.r / maxR); g.strokeStyle = o.c; g.lineWidth = o.w; g.beginPath(); g.arc(cx, cy, o.r, 0, Math.PI * 2); g.stroke(); }
    g.globalAlpha = 1;
    const cr = (90 + level * 120) * u;
    for (let k = 0; k < 4; k++) { g.fillStyle = STRIPE[k]; g.beginPath(); g.arc(cx, cy, cr * (1 - k * 0.2), 0, Math.PI * 2); g.fill(); }
    if (cover) { const s = cr * 0.9; g.save(); g.beginPath(); g.arc(cx, cy, s, 0, Math.PI * 2); g.clip(); g.drawImage(cover, cx - s, cy - s, s * 2, s * 2); g.restore(); }
    drawTitle(P, W, H, W / 2, H > W ? H * 0.88 : H - 90 * u, 'center');
  },
};
let peaks = [], rings = [], blobs = [], scroll = 0;

function rr(x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function reel(x, y, r, a) {
  g.fillStyle = '#fbf6ec'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#21140b';
  for (let k = 0; k < 6; k++) { const t = a + k * Math.PI / 3; g.beginPath(); g.arc(x + Math.cos(t) * r * 0.55, y + Math.sin(t) * r * 0.55, r * 0.16, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = STRIPE[1]; g.beginPath(); g.arc(x, y, r * 0.22, 0, Math.PI * 2); g.fill();
}

// grain tile, made once
const grain = document.createElement('canvas'); grain.width = grain.height = 256;
{ const gg = grain.getContext('2d'), d = gg.createImageData(256, 256); for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 22; } gg.putImageData(d, 0, 0); }
function tapeFx(W, H) {
  g.fillStyle = 'rgba(30,12,0,.07)';
  for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
  g.save(); g.globalCompositeOperation = 'overlay';
  const ox = Math.random() * 256, oy = Math.random() * 256;
  g.translate(-ox, -oy); g.fillStyle = g.createPattern(grain, 'repeat'); g.fillRect(0, 0, W + 256, H + 256); g.restore();
  if (playing && Math.random() < 0.04 + bass * 0.08) { const y = Math.random() * H; g.fillStyle = 'rgba(255,248,236,.12)'; g.fillRect(0, y, W, 6 + Math.random() * 30); }
}

// colour split: ghost copies pushed apart by the bass, like a misaligned tape head
const off = document.createElement('canvas'), og = off.getContext('2d');
function colourSplit(W, H) {
  // half-resolution copy: 4x less work, and the softness reads as colour bleed
  const w2 = W >> 1, h2 = H >> 1;
  if (off.width !== w2 || off.height !== h2) { off.width = w2; off.height = h2; }
  og.drawImage(cv, 0, 0, w2, h2);
  const d = (3 + bass * 16 + hitGlow * 10) * Math.min(W, H) / 1080;
  g.save(); g.globalAlpha = 0.28; g.globalCompositeOperation = opt.theme === 'dark' ? 'screen' : 'multiply';
  g.drawImage(off, d, 0, W, H); g.drawImage(off, -d, d * 0.3, W, H); g.restore();
}
// warm light leak + vignette, drifting slowly
function lightLeak(W, H) {
  const t = performance.now() / 4000, x = W * (0.5 + 0.45 * Math.sin(t)), y = H * (0.3 + 0.25 * Math.cos(t * 1.3));
  const leak = g.createRadialGradient(x, y, 0, x, y, Math.max(W, H) * 0.6);
  leak.addColorStop(0, `rgba(255,150,40,${0.18 + hitGlow * 0.12})`); leak.addColorStop(1, 'rgba(255,150,40,0)');
  g.save(); g.globalCompositeOperation = 'screen'; g.fillStyle = leak; g.fillRect(0, 0, W, H); g.restore();
  const v = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  v.addColorStop(0, 'rgba(20,8,0,0)'); v.addColorStop(1, 'rgba(20,8,0,.45)');
  g.fillStyle = v; g.fillRect(0, 0, W, H);
}

function frame() {
  analyse();
  const [W, H] = SIZES[opt.size];
  const P = PAL[opt.theme];
  if (opt.punch) {   // bass punch: the whole picture kicks in on every hit
    const z = 1 + hitGlow * 0.045 + bass * 0.015;
    g.save(); g.translate(W / 2, H / 2); g.scale(z, z); g.translate(-W / 2, -H / 2);
    STYLES[opt.style](P, W, H); g.restore();
  } else STYLES[opt.style](P, W, H);
  if (opt.split) colourSplit(W, H);
  if (opt.glow) lightLeak(W, H);
  if (opt.fx) tapeFx(W, H);
  if (buf) { const p = now() / dur(); g.fillStyle = STRIPE[1]; g.fillRect(0, H - 8, W * p, 8); }
  if (!document.activeElement || document.activeElement.id !== 'vSeek') $('#vSeek').value = buf ? Math.round(now() / dur() * 1000) : 0;
  $('#vTime').textContent = `${fmt(now())} / ${fmt(dur())}`;
  if (recorder) {
    const t = recEnd > recStart ? (now() - recStart) / (recEnd - recStart) : 0;
    $('#vRecBar').style.width = Math.min(100, t * 100) + '%';
    if (now() >= recEnd) stopRec();
  }
  requestAnimationFrame(frame);
}

// ---------- recording ----------
function pickType() {
  // H.264 + AAC plays everywhere (Instagram, TikTok); some browsers only offer H.264 + Opus, or WebM
  for (const t of ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'])
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return t;
  return '';
}
function startRec() {
  if (!buf) return;
  const type = pickType();
  if (!type || !cv.captureStream) { toast('This browser can’t record video. Try Chrome, Edge or Safari.'); return; }
  const len = +$('#vLen').value;
  recStart = now() >= dur() - 1 ? 0 : now();
  recEnd = len ? Math.min(dur(), recStart + len) : dur();
  const stream = new MediaStream([...cv.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const chunks = [];
  try { recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 }); }
  catch { recorder = new MediaRecorder(stream); }
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = () => {
    const ext = /mp4/.test(recorder.mimeType || type) ? 'mp4' : 'webm';
    const name = (($('#vTitle').value.trim() || fileName || 'chop-shop-beat').replace(/[^\w\- ]+/g, '').trim() || 'beat') + `-visualizer.${ext}`;
    download(new Blob(chunks, { type: (recorder.mimeType || type).split(';')[0] }), name);
    const mt = recorder.mimeType || type;
    $('#vRecMsg').textContent = ext === 'webm' ? 'Saved as .webm. YouTube takes it as is; for Instagram or TikTok, convert it to .mp4 first (or record in Safari or Chrome on a Mac or PC).'
      : /opus/.test(mt) ? 'Saved as .mp4 (H.264 video, Opus audio). YouTube and TikTok take it; if Instagram refuses it, convert the audio to AAC.' : 'Saved as .mp4, ready for Instagram, TikTok or YouTube.';
    recorder = null; gainOut.gain.value = 1; $('.vbar').hidden = true; ui();
  };
  gainOut.gain.value = $('#vMute').checked ? 0 : 1;
  play(recStart);
  recorder.start(250);
  $('.vbar').hidden = false; $('#vRecMsg').textContent = `Recording ${fmt(recEnd - recStart)}… keep this tab open.`; ui();
}
function stopRec() { if (recorder && recorder.state !== 'inactive') { recorder.stop(); pause(); } }

// ---------- controls ----------
function ui() {
  $('#vPlay').textContent = playing ? '❚❚ Pause' : '▶ Play';
  $('#vRec').textContent = recorder ? '■ Stop recording' : '● Record video';
  $('#vRec').classList.toggle('rec', !!recorder);
  ['#vSeek'].forEach(s => { $(s).disabled = !buf || !!recorder; });
}
function setSize() {
  const [W, H] = SIZES[opt.size]; cv.width = W; cv.height = H;
  const fr = cv.closest('.vizframe');
  fr.style.aspectRatio = `${W} / ${H}`;
  fr.style.width = `min(100%, calc(72vh * ${(W / H).toFixed(4)}))`;   // keep the shape: never taller than 72% of the screen
}
document.querySelectorAll('[data-style],[data-size],[data-theme]').forEach(b => b.addEventListener('click', () => {
  if (recorder && b.dataset.size) { toast('Stop recording to change the format'); return; }
  const k = b.dataset.style ? 'style' : b.dataset.size ? 'size' : 'theme';
  opt[k] = b.dataset[k];
  document.querySelectorAll(`[data-${k}]`).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  if (k === 'size') setSize();
}));
$('#vFx').addEventListener('change', e => { opt.fx = e.target.checked; });
for (const k of ['punch', 'split', 'glow']) $('#v' + k[0].toUpperCase() + k.slice(1)).addEventListener('change', e => { opt[k] = e.target.checked; });
$('#vPlay').addEventListener('click', () => playing ? pause() : play());
$('#vSeek').addEventListener('input', e => { if (!buf) return; const t = e.target.value / 1000 * dur(); if (playing) play(t); else offset = t; });
$('#vRec').addEventListener('click', () => recorder ? stopRec() : startRec());
const drop = $('#vDrop'), file = $('#vFile');
drop.addEventListener('click', () => file.click());
drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); load(e.dataTransfer.files[0]); });
file.addEventListener('change', () => load(file.files[0]));
$('#vCover').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) { cover = null; return; }
  try {
    const bmp = await createImageBitmap(f), s = Math.min(bmp.width, bmp.height), c = document.createElement('canvas'); c.width = c.height = 600;
    c.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 600, 600); cover = c;
  } catch { toast('Couldn’t read that image'); }
});
addEventListener('keydown', e => { if (e.code === 'Space' && buf && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)) { e.preventDefault(); playing ? pause() : play(); } });
const fillArtist = () => { const p = myProfile(); if (p && p.username && !$('#vArtist').value) $('#vArtist').value = '@' + p.username; };
onUser(fillArtist); onProfiles(fillArtist);

setSize();
document.fonts?.load('80px Shrikhand').catch(() => {});
requestAnimationFrame(frame);
