// Shared interface on every page: grouped menus (dropdowns on desktop, a drawer on phones), the account
// menu and bell, site search (Ctrl+K or /), offline support and the "Install app" button.
import './navuser.js?v=20261201n';

const nav = document.querySelector('nav.top');
const desktop = () => matchMedia('(hover: hover) and (min-width: 961px)').matches;

if (nav) {
  const here = location.pathname.split('/').pop() || 'index.html';
  nav.querySelectorAll('.navlinks a[href]').forEach(a => {
    if (a.getAttribute('href') === here) {
      a.setAttribute('aria-current', 'page');
      a.closest('.ngroup')?.classList.add('cur');
    }
  });
  // colour-code the page by its section (Clear / Make / Share / You): header stripes, accents, active menu
  const cur = nav.querySelector('.ngroup.cur > button, .ngroup.cur > a');
  const sec = here === 'index.html' ? 'home' : (cur?.textContent || '').trim().toLowerCase().replace(/[^a-z]/g, '');
  if (sec) document.documentElement.dataset.sec = sec;

  const menuBtn = nav.querySelector('.menubtn');
  const setOpen = (g, open) => {
    const was = g.classList.contains('open');
    g.classList.toggle('open', open);
    g.querySelector('.ngbtn')?.setAttribute('aria-expanded', String(open));
    if (open && !was) document.dispatchEvent(new CustomEvent('ngroup-open', { detail: g }));
  };
  const closeGroups = except => nav.querySelectorAll('.ngroup').forEach(g => { if (g !== except) setOpen(g, false); });
  const setMenu = open => {
    nav.classList.toggle('menu-open', open);
    menuBtn?.setAttribute('aria-expanded', String(open));
    document.documentElement.classList.toggle('menu-lock', open);
  };

  // delegated, so menus added later (the account menu, the bell) work too
  nav.addEventListener('click', e => {
    const b = e.target.closest('.ngbtn');
    if (!b) return;
    const g = b.closest('.ngroup');
    // if hovering just opened it, a click keeps it open instead of closing it again
    const justHovered = Date.now() - (+g.dataset.hoverAt || 0) < 600;
    g.dataset.hoverAt = '';
    closeGroups(g);
    setOpen(g, justHovered || !g.classList.contains('open'));
  });
  nav.addEventListener('mouseover', e => {
    if (!desktop()) return;
    const g = e.target.closest('.ngroup');
    if (g && !g.classList.contains('open')) { closeGroups(g); g.dataset.hoverAt = String(Date.now()); setOpen(g, true); }
  });
  nav.addEventListener('mouseout', e => {
    if (!desktop()) return;
    const g = e.target.closest('.ngroup');
    if (g && !g.contains(e.relatedTarget)) setOpen(g, false);
  });
  nav.addEventListener('focusout', e => {
    const g = e.target.closest('.ngroup');
    if (g && e.relatedTarget && !g.contains(e.relatedTarget)) setOpen(g, false);
  });

  menuBtn?.addEventListener('click', () => setMenu(!nav.classList.contains('menu-open')));
  document.addEventListener('click', e => { if (!nav.contains(e.target)) { closeGroups(); setMenu(false); } });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const openBtn = nav.querySelector('.ngroup.open .ngbtn');
    closeGroups();
    if (nav.classList.contains('menu-open')) { setMenu(false); menuBtn?.focus(); }
    else openBtn?.focus();
  });
  matchMedia('(min-width: 961px)').addEventListener('change', () => setMenu(false));

  // search
  const sb = document.createElement('button');
  sb.type = 'button';
  sb.className = 'iconbtn searchbtn';
  sb.title = 'Search (Ctrl+K)';
  sb.setAttribute('aria-label', 'Search the site');
  sb.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m15.5 15.5 5 5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  nav.querySelector('#navUser')?.before(sb);
  const openSearch = () => import('./search.js?v=20261201n').then(m => m.openSearch()).catch(e => console.error(e));
  sb.addEventListener('click', openSearch);
  document.addEventListener('keydown', e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable;
    if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) { e.preventDefault(); openSearch(); }
  });
}

// offline support + install as an app (only on the real https site)
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('Offline support unavailable', e));
}
let installEvent = null;
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installEvent = e;
  document.querySelectorAll('.installbtn').forEach(b => { b.hidden = false; });
});
document.addEventListener('click', async e => {
  const b = e.target.closest('.installbtn');
  if (!b || !installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice.catch(() => {});
  installEvent = null;
  b.hidden = true;
});
