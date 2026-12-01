// Getting-started checklist: remembers which first steps you've done (in this browser).
export const STEPS = [
  ['profile', 'Pick a username', 'profile.html', 'So your kits, flips and beats carry your name.'],
  ['dig', 'Dig a record', 'crate.html', 'Flip through the crate and open a record.'],
  ['chop', 'Chop a sample', 'library.html', 'Drop a loop into the library and slice it into pads.'],
  ['beat', 'Make a beat', 'beats.html', 'Press play in the beat maker.'],
  ['flip', 'Post a flip', 'flips.html', 'Show what you made, or enter the weekly challenge.'],
  ['save', 'Save something to a crate', 'library.html#browse', 'Hit ☆ Save on a kit, flip or beat you like.'],
];
const KEY = 'cs-steps', HIDE = 'cs-steps-hidden';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
export const done = () => read();
export function markStep(k) {
  const d = read();
  if (d[k]) return;
  d[k] = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {}
  document.dispatchEvent(new CustomEvent('cs-step', { detail: k }));
}
export const hidden = () => { try { return localStorage.getItem(HIDE) === '1'; } catch { return false; } };
export const hide = v => { try { localStorage.setItem(HIDE, v ? '1' : '0'); } catch {} };
