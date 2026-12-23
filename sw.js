// Keeps the app's own files on the computer, so the page opens when the internet is down.
// Always asks the internet first, so a new version is used at once. Never keeps records, sign-in or anything from the database.
const KEEP = 'gfb-qms-1', FILES = ['./', 'live.js', 'config.js', 'offline.js', 'store.js', 'app.js', 'style.css', 'vendor/supabase.js'];
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(KEEP).then(c => Promise.all(FILES.map(f => c.add(new Request(f, { cache: 'reload' })).catch(() => {}))))); });
addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k.startsWith('gfb-qms-') && k !== KEEP).map(k => caches.delete(k)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url), at = u.pathname.slice(new URL(registration.scope).pathname.length);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(registration.scope) || !(e.request.mode === 'navigate' || FILES.includes(at))) return;
  const kept = async () => await caches.match(e.request, { ignoreSearch: true, cacheName: KEEP }) || (e.request.mode === 'navigate' ? caches.match(registration.scope, { cacheName: KEEP }) : undefined);
  e.respondWith((async () => {
    const net = fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(KEEP).then(k => k.put(e.request, c))); } return r; });
    // A line that hangs is treated like no line after 6 seconds
    try { return await Promise.race([net, new Promise((_, no) => setTimeout(no, 6000))]); } catch (x) { return await kept() || net.catch(() => Response.error()); }
  })());
});
