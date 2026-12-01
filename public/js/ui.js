// Shared interface: grouped main menu (dropdowns on desktop, a drawer on phones) and current-page marking.
const nav = document.querySelector('nav.top');
if (nav) {
  const here = location.pathname.split('/').pop() || 'index.html';
  nav.querySelectorAll('.navlinks a[href]').forEach(a => {
    if (a.getAttribute('href') === here) {
      a.setAttribute('aria-current', 'page');
      a.closest('.ngroup')?.classList.add('cur');
    }
  });

  const menuBtn = nav.querySelector('.menubtn');
  const groups = [...nav.querySelectorAll('.ngroup')];
  const closeGroups = except => groups.forEach(g => {
    if (g === except) return;
    g.classList.remove('open');
    g.querySelector('.ngbtn')?.setAttribute('aria-expanded', 'false');
  });
  const setMenu = open => {
    nav.classList.toggle('menu-open', open);
    menuBtn?.setAttribute('aria-expanded', String(open));
    document.documentElement.classList.toggle('menu-lock', open);
  };

  groups.forEach(g => {
    const b = g.querySelector('.ngbtn');
    b?.addEventListener('click', () => {
      // if hovering just opened it, a click keeps it open instead of closing it again
      const justHovered = Date.now() - (+g.dataset.hoverAt || 0) < 600;
      const open = justHovered || !g.classList.contains('open');
      g.dataset.hoverAt = '';
      closeGroups(g);
      g.classList.toggle('open', open);
      b.setAttribute('aria-expanded', String(open));
    });
    // desktop: open on hover too, close when the pointer leaves
    g.addEventListener('mouseenter', () => { if (matchMedia('(hover: hover) and (min-width: 961px)').matches) { closeGroups(g); if (!g.classList.contains('open')) g.dataset.hoverAt = String(Date.now()); g.classList.add('open'); b?.setAttribute('aria-expanded', 'true'); } });
    g.addEventListener('mouseleave', () => { if (matchMedia('(hover: hover) and (min-width: 961px)').matches) { g.classList.remove('open'); b?.setAttribute('aria-expanded', 'false'); } });
    g.addEventListener('focusout', e => { if (!g.contains(e.relatedTarget)) { g.classList.remove('open'); b?.setAttribute('aria-expanded', 'false'); } });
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
}
