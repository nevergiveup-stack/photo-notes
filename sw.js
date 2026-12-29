// 離線時仍可開啟；有網路時一律拿最新版。另外負責接收 Android 分享過來的圖片。
const SHELL = 'pn-shell-7';
const FILES = ['./', 'style.css', 'config.js', 'db.js', 'drive.js', 'samples.js', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('pn-shell-') && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  if (e.request.method === 'POST' && u.pathname.endsWith('/share')) return e.respondWith(receive(e.request));
  if (e.request.method !== 'GET') return;
  e.respondWith((async () => {
    const c = await caches.open(SHELL);
    try {
      const r = await fetch(u.href, { cache: 'no-cache' });
      if (r.ok) e.waitUntil(c.put(u.origin + u.pathname, r.clone()));
      return r;
    } catch (err) {
      const hit = await c.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' && await c.match('./'));
      if (hit) return hit;
      throw err;
    }
  })());
});
async function receive(req) {
  const f = await req.formData(), c = await caches.open('pn-share');
  let n = 0;
  for (const p of f.getAll('photos')) if (p instanceof File && p.size) await c.put(`shared/${Date.now()}-${n++}`, new Response(p, { headers: { 'Content-Type': p.type } }));
  const note = [...new Set(['title', 'text', 'url'].map(k => f.get(k)).filter(Boolean))].join('\n');
  if (note) await c.put('shared/note', new Response(note));
  return Response.redirect('./?shared=1', 303);
}
