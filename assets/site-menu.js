/* ============================================================
   Assure Gold - shared mobile menu (the 3-line button)
   One list of links for every page, so the menu is the same
   everywhere. Edit MENU below to change it on all pages.

   - Page already has a working menu (#mobileMenu): only its links
     are replaced; the page's own open/close code keeps working.
   - Page has the button but no menu: this file builds the menu
     and makes the button open and close it.
   ============================================================ */
(function () {
  var MENU = [
    ['/', 'Home'],
    ['/sell-916-gold-singapore.html', 'Sell Gold'],
    ['/gold-price-today-singapore', 'Today’s Price'],
    ['/buyback.html', 'Buyback Calculator'],
    ['/preloved-gold-jewellery-singapore.html', 'Buy Preloved'],
    ['/#custom', 'Custom Chains'],
    ['/#tradein', 'Trade-In'],
    ['/#trust', 'Trust & Licence'],
    ['/verify.html', '✓ Verify'],
    ['https://wa.me/6593430242', '💬 WhatsApp Us']
  ];

  function norm(p) { return (p || '/').replace(/index\.html$/, '').replace(/\/$/, '') || '/'; }

  function linksHtml() {
    var here = norm(location.pathname);
    return MENU.map(function (m) {
      var href = m[0], ext = /^https?:/.test(href);
      var on = !ext && href.indexOf('#') < 0 && norm(href) === here;
      var a = document.createElement('a');
      a.href = href; a.textContent = m[1];
      if (on) { a.className = 'on'; a.setAttribute('aria-current', 'page'); }
      if (ext) { a.target = '_blank'; a.rel = 'noopener'; }
      return a.outerHTML;
    }).join('');
  }

  function init() {
    var btn = document.getElementById('hamburger');
    if (!btn) return;
    var menu = document.getElementById('mobileMenu');

    if (menu) {                                            // page wires it itself
      menu.innerHTML = linksHtml();
      menu.addEventListener('click', function (e) {          // close after tapping a link
        if (e.target.closest('a') && menu.classList.contains('open')) btn.click();
      });
      return;
    }

    // Build the menu for pages that only had the button
    var css = document.createElement('style');
    css.textContent =
      '.ag-mm{position:fixed;left:0;right:0;bottom:0;top:64px;background:#fff!important;z-index:9000;display:flex;flex-direction:column;padding:24px 24px 40px;gap:0;overflow-y:auto;transform:translateX(100%);transition:transform .35s ease;visibility:hidden}' +
      '.ag-mm.open{transform:none;visibility:visible}' +
      '.ag-mm a{font-family:var(--cinzel,var(--serif,Georgia,serif));font-size:14px;letter-spacing:.2em;text-transform:uppercase;color:var(--ink,#14171b);text-decoration:none;border-bottom:1px solid rgba(174,138,62,.18);padding:16px 0}' +
      '.ag-mm a.on{color:var(--g2,#8c6d2e)}' +
      '#hamburger{display:none;flex-direction:column;gap:5px;background:none;border:0;cursor:pointer;padding:6px}' +
      '#hamburger span{display:block;width:22px;height:2px;background:var(--ink,#14171b);border-radius:2px;transition:all .3s}' +
      '#hamburger.open span:nth-child(1){transform:translateY(7px) rotate(45deg)}' +
      '#hamburger.open span:nth-child(2){opacity:0}' +
      '#hamburger.open span:nth-child(3){transform:translateY(-7px) rotate(-45deg)}' +
      '@media(max-width:1020px){#hamburger{display:flex}}';
    document.head.appendChild(css);

    menu = document.createElement('nav');
    menu.className = 'ag-mm'; menu.id = 'mobileMenu'; menu.setAttribute('aria-label', 'Menu');
    menu.innerHTML = linksHtml();
    document.body.appendChild(menu);

    function place() {
      var h = document.querySelector('header');
      if (h) menu.style.top = Math.max(0, h.getBoundingClientRect().bottom) + 'px';
    }
    function setOpen(open) {
      place();
      btn.classList.toggle('open', open); menu.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      document.documentElement.style.overflow = open ? 'hidden' : '';
    }
    btn.setAttribute('aria-controls', 'mobileMenu'); btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', function () { setOpen(!menu.classList.contains('open')); });
    menu.addEventListener('click', function (e) { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
    window.addEventListener('resize', function () { if (window.innerWidth > 1020) setOpen(false); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
