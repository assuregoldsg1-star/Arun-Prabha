/* ============================================================
   Assure Gold - shared live gold price for every page.

   agPrice() returns the same JSON shape as /api/gold-price?format=json:
     { live, updated, spot999, market916, buyback:{999,916,...}, preloved916,
       margins, premium, source }

   1. Ask our own server (/api/gold-price). If it has a live rate, use it.
   2. If the server could not get a live rate (live:false), fetch the gold
      price straight from the visitor's browser (gold-api.com + live FX)
      and apply the SAME margins the server sent back.
   3. If that also fails, return the server's answer (live:false), so the
      page shows its "indicative / confirm on WhatsApp" message.
   ============================================================ */
(function () {
  var PURITY = { '999': 0.999, '916': 0.916, '850': 0.850, '750': 0.750, '585': 0.585, '375': 0.375 };

  function getJSON(url, ms) {
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var t = ctl ? setTimeout(function () { ctl.abort(); }, ms || 5000) : null;
    return fetch(url, { cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .finally(function () { if (t) clearTimeout(t); });
  }

  function sane999(v) { return v > 60 && v < 400; } /* S$/g sanity range */

  async function browserSpot999() {
    /* gold-api.com spot first; Coinbase PAXG (gold-backed token) as backup */
    var res = await Promise.allSettled([
      getJSON('https://api.gold-api.com/price/XAU'),
      getJSON('https://open.er-api.com/v6/latest/USD'),
      getJSON('https://api.coinbase.com/v2/prices/PAXG-USD/spot')
    ]);
    var val = function (i) { return res[i].status === 'fulfilled' ? res[i].value : null; };
    var g = val(0), f = val(1), c = val(2);
    var fx = f && f.rates && f.rates.SGD;
    var usd = (g && g.price > 500) ? g.price : (c && c.data && parseFloat(c.data.amount));
    if (!(usd > 500) || !(fx > 1.1 && fx < 1.7)) throw new Error('browser feed failed');
    var v = (usd * fx) / 31.1035;
    if (!sane999(v)) throw new Error('bad browser price');
    return v;
  }

  function build(spot, margins, premium, base) {
    var bb = {};
    Object.keys(PURITY).forEach(function (k) {
      var mg = margins && margins[k] !== undefined ? margins[k] : 15;
      bb[k] = Math.max(0, +(spot * PURITY[k] - mg).toFixed(2));
    });
    return Object.assign({}, base, {
      live: true,
      updated: new Date().toISOString(),
      spot999: +spot.toFixed(2),
      market916: +(spot * 0.916).toFixed(2),
      buyback: bb,
      preloved916: +(spot * 0.916 + (premium || 0)).toFixed(2),
      source: 'browser'
    });
  }

  var inflight = null;
  window.agPrice = function () {
    if (inflight) return inflight;
    inflight = (async function () {
      var server = null;
      try { server = await getJSON('/api/gold-price?format=json', 8000); } catch (e) {}
      if (server && server.live && server.spot999 > 0) return server;
      if (!server || !server.margins) throw new Error('price server unavailable'); /* never guess margins */
      try {
        var spot = await browserSpot999();
        return build(spot, server && server.margins, server && server.premium, server || {});
      } catch (e) {
        return server;
      }
    })().finally(function () { setTimeout(function () { inflight = null; }, 0); });
    return inflight;
  };
})();
