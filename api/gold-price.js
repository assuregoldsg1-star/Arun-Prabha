// ============================================================
//  Assure Gold - "Gold price today" pages (Vercel serverless)
//
//  Serves /gold-price-today-singapore (en), /zh/... and /ms/...
//  with today's rates written into the HTML, so Google and AI
//  crawlers can read the prices (client-side JS prices are invisible
//  to most crawlers).
//
//  Margins are NOT hard-coded here. They are read from the live
//  site files the Website Manager already edits:
//     buyback.html  -> var BB_MARGIN = {...}   (buyback margin per purity)
//     index.html    -> CFG.preloved           (preloved premium per gram)
//  So changing prices in the admin panel updates this page too.
//
//  ?format=json returns the numbers only (used by the sell-916 page).
// ============================================================
var fs = require('fs');
var path = require('path');

var ROOT = process.cwd();
var FALLBACK_999 = 146.88;           // same fallback as buyback.html
var PURITY = { '999': 0.999, '916': 0.916, '850': 0.850, '750': 0.750, '585': 0.585, '375': 0.375 };
var DEFAULT_MARGIN = { '999': 10, '916': 6, '850': 15, '750': 15, '585': 15, '375': 15 };
var DEFAULT_PRELOVED = 12;

function readFile(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; }
}

function readMargins() {
  var html = readFile('buyback.html');
  var m = html.match(/var BB_MARGIN = (\{[^}]*\})/);
  if (!m) return DEFAULT_MARGIN;
  try { return JSON.parse(m[1].replace(/'/g, '"')); } catch (e) { return DEFAULT_MARGIN; }
}

function readPrelovedPremium() {
  var html = readFile('index.html');
  var m = html.match(/var CFG=\{[^}]*preloved:\s*([\d.]+)/);
  return m ? parseFloat(m[1]) : DEFAULT_PRELOVED;
}

async function fetchJSON(url, ms) {
  var ctl = new AbortController();
  var t = setTimeout(function () { ctl.abort(); }, ms || 4000);
  try {
    var r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'assure-gold-price-page' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function spot999() {
  var live = false, perGram = FALLBACK_999;
  try {
    var g = await fetchJSON('https://api.gold-api.com/price/XAU');
    if (g && g.price > 500) {
      var fx = 1.338;
      try {
        var f = await fetchJSON('https://open.er-api.com/v6/latest/USD');
        var s = f && f.rates && f.rates.SGD;
        if (s > 1.2 && s < 1.6) fx = s;
      } catch (e) {}
      perGram = (g.price * fx) / 31.1035;
      live = true;
    }
  } catch (e) {}
  return { perGram: perGram, live: live };
}

function compute(spot, margins, premium) {
  var buy = {};
  Object.keys(PURITY).forEach(function (k) {
    var mg = margins[k] !== undefined ? margins[k] : 15;
    buy[k] = Math.max(0, spot * PURITY[k] - mg);
  });
  return {
    spot999: spot,
    market916: spot * 0.916,
    buyback: buy,
    preloved916: spot * 0.916 + premium
  };
}

function money(n, d) {
  return n.toLocaleString('en-SG', { minimumFractionDigits: d === undefined ? 2 : d, maximumFractionDigits: d === undefined ? 2 : d });
}

function sgtParts(now) {
  var o = { timeZone: 'Asia/Singapore' };
  return {
    iso: new Intl.DateTimeFormat('en-CA', Object.assign({ year: 'numeric', month: '2-digit', day: '2-digit' }, o)).format(now),
    en: new Intl.DateTimeFormat('en-SG', Object.assign({ day: 'numeric', month: 'short', year: 'numeric' }, o)).format(now),
    zh: new Intl.DateTimeFormat('zh-SG', Object.assign({ year: 'numeric', month: 'long', day: 'numeric' }, o)).format(now),
    ms: new Intl.DateTimeFormat('ms-MY', Object.assign({ day: 'numeric', month: 'long', year: 'numeric' }, o)).format(now),
    time: new Intl.DateTimeFormat('en-SG', Object.assign({ hour: '2-digit', minute: '2-digit', hour12: false }, o)).format(now)
  };
}

module.exports = async function (req, res) {
  var lang = String((req.query && req.query.lang) || 'en');
  if (['en', 'zh', 'ms'].indexOf(lang) < 0) lang = 'en';

  var s = await spot999();
  var p = compute(s.perGram, readMargins(), readPrelovedPremium());
  var now = new Date();
  var d = sgtParts(now);

  // One shared snapshot for every page: cache 60s at the edge (short, so all pages
  // stay on the same rate). Fallback: cache 30s so it recovers fast.
  res.setHeader('Cache-Control', s.live ? 'public, s-maxage=60, stale-while-revalidate=30' : 'public, s-maxage=30');

  if (req.query && req.query.format === 'json') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.status(200).send(JSON.stringify({
      live: s.live, updated: now.toISOString(),
      spot999: +p.spot999.toFixed(2), market916: +p.market916.toFixed(2),
      buyback: Object.keys(p.buyback).reduce(function (o, k) { o[k] = +p.buyback[k].toFixed(2); return o; }, {}),
      preloved916: +p.preloved916.toFixed(2)
    }));
    return;
  }

  var tpl = readFile('api/_price/' + lang + '.html');
  if (!tpl) { res.status(500).send('Template missing'); return; }

  var tokens = {
    DATE_ISO: d.iso, DATE_EN: d.en, DATE_ZH: d.zh, DATE_MS: d.ms, TIME: d.time,
    SPOT999: money(p.spot999), MARKET916: money(p.market916),
    BB999: money(p.buyback['999']), BB916: money(p.buyback['916']),
    BB750: money(p.buyback['750']), BB585: money(p.buyback['585']),
    PRE916: money(p.preloved916),
    BB916_10G: money(p.buyback['916'] * 10, 0), BB916_20G: money(p.buyback['916'] * 20, 0),
    BB916_50G: money(p.buyback['916'] * 50, 0), PRE916_20G: money(p.preloved916 * 20, 0),
    BB916_RAW: p.buyback['916'].toFixed(2),
    STATUS_EN: s.live ? 'Live rate' : 'Indicative rate (live feed unavailable)',
    STATUS_ZH: s.live ? '实时价格' : '参考价格（实时数据暂不可用）',
    STATUS_MS: s.live ? 'Harga langsung' : 'Harga anggaran (suapan langsung tidak tersedia)'
  };
  var html = tpl.replace(/\{\{([A-Z0-9_]+)\}\}/g, function (m, k) { return tokens[k] !== undefined ? tokens[k] : m; });

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(html);
};
