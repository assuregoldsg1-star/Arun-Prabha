/* ============================================================
   Assure Gold - mark WhatsApp messages from ad visitors.

   If the visitor arrived from a paid ad (Google: gclid or
   utm_medium=cpc; Meta: fbclid with utm_medium=paid, or
   utm_source=facebook/instagram with a paid medium), every WhatsApp
   message they send from the site starts with
   "Hi Assure Gold, I saw your ad on Google." (or Facebook / Instagram),
   so you can tell ad leads apart in WhatsApp.
   The ad source is remembered for the visit (sessionStorage).
   ============================================================ */
(function () {
  var KEY = 'agAdSource';
  var PAID = /^(cpc|ppc|paid|paidsocial|paid_social|ads?)$/i;

  function detect() {
    try {
      var q = new URLSearchParams(location.search);
      var src = (q.get('utm_source') || '').toLowerCase();
      var med = q.get('utm_medium') || '';
      if (q.get('gclid') || q.get('gbraid') || q.get('wbraid') || (src.indexOf('google') === 0 && PAID.test(med))) return 'Google';
      if (PAID.test(med) && src.indexOf('instagram') === 0) return 'Instagram';
      if (PAID.test(med) && (src.indexOf('facebook') === 0 || src.indexOf('meta') === 0 || src === 'fb')) return 'Facebook';
    } catch (e) {}
    return '';
  }

  var ad = detect();
  try {
    if (ad) sessionStorage.setItem(KEY, ad);
    else ad = sessionStorage.getItem(KEY) || '';
  } catch (e) {}
  if (!ad) return;

  var line = 'I saw your ad on ' + ad + '.';

  function tag(msg) {
    msg = msg || '';
    if (msg.indexOf(line) >= 0) return msg;
    var m = msg.match(/^\s*(hi|hello)\s+assure\s+gold\s*[,!.]?\s*/i);
    if (m) {
      var rest = msg.slice(m[0].length);
      return 'Hi Assure Gold, ' + line + (rest ? ' ' + rest.charAt(0).toUpperCase() + rest.slice(1) : '');
    }
    return 'Hi Assure Gold, ' + line + (msg ? ' ' + msg : '');
  }

  // Rewrite at click time, so links whose text is set later (e.g. the calculator) are covered too.
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (!/^https:\/\/wa\.me\//i.test(href)) return;
    try {
      var u = new URL(href);
      u.searchParams.set('text', tag(u.searchParams.get('text')));
      a.setAttribute('href', u.toString());
    } catch (err) {}
  }, true);
})();
