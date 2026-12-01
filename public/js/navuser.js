// The right side of the top bar: Sign in, or the notification bell + your account menu.
import { $, esc } from './core.js?v=20261201j';
import { fbOk, state, onUser, signIn, signOutUser } from './fb.js?v=20261201j';
import { avatar, myProfile, onProfiles } from './profiles.js?v=20261201j';
import { onNotifs, unreadCount, bellList, markAllRead } from './notify.js?v=20261201j';
import { onSocial, unreadMsgs } from './social.js?v=20261201j';
import { markStep } from './progress.js?v=20261201j';

const BELL = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 3a6 6 0 0 0-6 6v3.6L4.3 15.4A1 1 0 0 0 5.2 17h13.6a1 1 0 0 0 .9-1.6L18 12.6V9a6 6 0 0 0-6-6Zm-2.5 15a2.5 2.5 0 0 0 5 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

function render() {
  const box = $('#navUser');
  if (!box) return;
  if (!fbOk) { box.hidden = true; return; }
  if (!state.ready) return;
  if (!state.me) {
    box.innerHTML = '<button class="btn sm navbtn" type="button" id="authBtn">Sign in</button>';
    box.querySelector('#authBtn').onclick = signIn;
    return;
  }
  const p = myProfile();
  if (p && p.username) markStep('profile');
  const n = unreadCount();
  const wasOpen = [...box.querySelectorAll('.ngroup.open')].map(g => g.dataset.g);
  const page = location.pathname.split('/').pop() || 'index.html';
  const link = (href, title, sub, extra = '') => `<a class="l" href="${href}"${href === page ? ' aria-current="page"' : ''}><b>${title}${extra}</b><em>${sub}</em></a>`;
  box.innerHTML = `
    <div class="ngroup bell" data-g="bell"><button class="ngbtn iconbtn" type="button" aria-expanded="false" aria-label="Notifications${n ? `, ${n} new` : ''}" title="Notifications">${BELL}${n ? `<span class="nbadge">${n > 9 ? '9+' : n}</span>` : ''}</button>
      <div class="ngpanel bellpanel"><div class="bellhead"><b>Notifications</b></div><div class="belllist">${bellList()}</div></div></div>
    <div class="ngroup usermenu" data-g="me"><button class="ngbtn navme" type="button" aria-expanded="false" aria-label="Your account">${avatar(state.uid, state.me.displayName)}<span>${esc(p && p.username ? '@' + p.username : 'Set up profile')}</span>${unreadMsgs ? '<span class="ndot" aria-hidden="true"></span>' : ''}</button>
      <div class="ngpanel">
        ${link('profile.html', 'Your profile', 'Your kits, flips, beats and followers')}
        ${link('feed.html', 'Following', 'New posts from producers you follow')}
        ${link('saved.html', 'Your crates', 'Kits, flips and beats you saved')}
        ${link('inbox.html', 'Messages', 'Beat market conversations', unreadMsgs ? ` <span class="pill warn">${unreadMsgs} new</span>` : '')}
        ${link('tracker.html', 'Clearance tracker', 'Your sample requests and split sheets')}
        ${state.admin ? link('admin.html', 'Admin', 'Reports, moderation, verified sellers') : ''}
        <button class="l signout" type="button" id="navOut"><b>Sign out</b></button>
      </div></div>`;
  wasOpen.forEach(g => { const el = box.querySelector(`.ngroup[data-g="${g}"]`); if (el) { el.classList.add('open'); el.querySelector('.ngbtn')?.setAttribute('aria-expanded', 'true'); } });
  box.querySelector('#navOut').onclick = async () => { await signOutUser(); location.href = 'index.html'; };
}

// mark notifications read a moment after the bell opens
let readTimer = 0;
document.addEventListener('ngroup-open', e => {
  if (e.detail?.dataset?.g !== 'bell') return;
  clearTimeout(readTimer);
  readTimer = setTimeout(markAllRead, 1500);
});

onUser(render);
onProfiles(render);
onNotifs(render);
onSocial(render);
