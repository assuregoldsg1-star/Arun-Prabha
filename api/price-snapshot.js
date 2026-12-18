// ============================================================
//  Assure Gold - daily price snapshot (Vercel cron, once a day)
//
//  Saves today's 916 / 999 buyback rate to data/price-history.json
//  in the GitHub repo, so the Gold Price Today page can show
//  "yesterday" and "this week". Runs at 02:00 UTC = 10:00 SGT.
//
//  Safe to call more than once: it saves at most one row per day,
//  and only when the price feed is live.
//  Uses the same GITHUB_TOKEN as /api/publish (set in Vercel).
// ============================================================
var REPO_OWNER = process.env.GITHUB_OWNER || 'assuregoldsg1-star';
var REPO_NAME = process.env.GITHUB_REPO || 'Arun-Prabha';
var BRANCH = process.env.GITHUB_BRANCH || 'main';
var FILE = 'data/price-history.json';
var KEEP_DAYS = 90;

async function gh(path, method, body) {
  var r = await fetch('https://api.github.com' + path, {
    method: method || 'GET',
    headers: {
      'Authorization': 'Bearer ' + process.env.GITHUB_TOKEN,
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'assure-gold-snapshot',
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  var t = await r.text(), j; try { j = JSON.parse(t); } catch (e) { j = t; }
  if (!r.ok) throw new Error('GitHub ' + (method || 'GET') + ' ' + r.status + ': ' + (j && j.message || t));
  return j;
}

module.exports = async function (req, res) {
  res.setHeader('Cache-Control', 'no-store');
  // Vercel cron sends "Authorization: Bearer <CRON_SECRET>" when CRON_SECRET is set.
  var secret = process.env.CRON_SECRET;
  var auth = req.headers['authorization'] || '';
  var ua = String(req.headers['user-agent'] || '');
  if (secret ? auth !== 'Bearer ' + secret : ua.indexOf('vercel-cron') < 0) {
    res.status(401).json({ error: 'Not allowed' }); return;
  }
  if (!process.env.GITHUB_TOKEN) { res.status(500).json({ error: 'GITHUB_TOKEN missing' }); return; }

  try {
    var host = req.headers['x-forwarded-host'] || req.headers.host || 'assuregold.sg';
    var pr = await fetch('https://' + host + '/api/gold-price?format=json', { cache: 'no-store' });
    var p = await pr.json();
    if (!p || !p.live || !(p.buyback && p.buyback['916'] > 0)) { res.status(200).json({ saved: false, reason: 'price feed not live' }); return; }

    var now = new Date(p.updated || Date.now());
    var o = { timeZone: 'Asia/Singapore' };
    var date = new Intl.DateTimeFormat('en-CA', Object.assign({ year: 'numeric', month: '2-digit', day: '2-digit' }, o)).format(now);
    var time = new Intl.DateTimeFormat('en-SG', Object.assign({ hour: '2-digit', minute: '2-digit', hour12: false }, o)).format(now);

    var path = '/repos/' + REPO_OWNER + '/' + REPO_NAME + '/contents/' + FILE;
    var cur = null, list = [];
    try {
      cur = await gh(path + '?ref=' + BRANCH);
      list = JSON.parse(Buffer.from(cur.content, 'base64').toString('utf8'));
      if (!Array.isArray(list)) list = [];
    } catch (e) { if (!/ 404:/.test(e.message)) throw e; }

    if (list.some(function (h) { return h.date === date; })) { res.status(200).json({ saved: false, reason: 'already saved for ' + date }); return; }

    list.push({ date: date, time: time, spot999: p.spot999, bb999: p.buyback['999'], bb916: p.buyback['916'] });
    list.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    list = list.slice(-KEEP_DAYS);
    var text = '[\n' + list.map(function (h) { return '  ' + JSON.stringify(h); }).join(',\n') + '\n]\n';

    await gh(path, 'PUT', {
      message: 'Daily gold price snapshot ' + date,
      content: Buffer.from(text, 'utf8').toString('base64'),
      branch: BRANCH,
      sha: cur ? cur.sha : undefined
    });
    res.status(200).json({ saved: true, date: date, bb916: p.buyback['916'] });
  } catch (e) {
    console.error('[price-snapshot]', e.message);
    res.status(500).json({ error: e.message });
  }
};
