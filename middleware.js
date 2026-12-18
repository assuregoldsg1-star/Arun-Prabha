// 1) Locks the Website Manager (ag-admin.html) behind a password prompt.
//    Password = the same editor code used for publishing (Vercel env var EDITOR_CODE).
//    Username can be anything.
// 2) Serves the homepage ("/") through /api/gold-price?page=home, which writes
//    today's buyback rates into the HTML so Google sees numbers, not "S$ —".
//    (A vercel.json rewrite can't do this: the static index.html always wins.)
export const config = { matcher: ['/', '/ag-admin.html', '/ag-admin'] };

export default function middleware(request) {
  const url = new URL(request.url);

  if (url.pathname === '/') {
    // Only the public site. Other hosts (e.g. controlpanel.) keep their own handling.
    if (url.hostname !== 'assuregold.sg') return;
    if (request.method !== 'GET' && request.method !== 'HEAD') return;
    const dest = new URL('/api/gold-price', url.origin);
    dest.searchParams.set('page', 'home');
    return new Response(null, { headers: { 'x-middleware-rewrite': dest.toString() } });
  }

  const code = process.env.EDITOR_CODE;
  const auth = request.headers.get('authorization') || '';
  if (code && auth.startsWith('Basic ')) {
    try {
      const decoded = atob(auth.slice(6));
      const password = decoded.slice(decoded.indexOf(':') + 1);
      if (password === code) return; // allowed: continue to the page
    } catch (e) {}
  }
  return new Response('Authentication required', {
    status: 401,
    headers: {
      'WWW-Authenticate': 'Basic realm="Assure Gold Admin", charset="UTF-8"',
      'X-Robots-Tag': 'noindex, nofollow',
      'Cache-Control': 'no-store'
    }
  });
}
