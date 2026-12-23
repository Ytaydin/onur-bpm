/* İnternetsiz çalışma. Yeni sürüm yayınlarken SURUM'u artır; telefon bir sonraki açılışta yenisini kullanır, liste silinmez. */
const SURUM = 'onurbpm-1.2-1';
const FILES = ['./', 'stil.css', 'core.js', 'ses.js', 'app.js', 'manifest.webmanifest', 'simge-180.png', 'simge-192.png', 'simge-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(SURUM)
  .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(n => n.startsWith('onurbpm-') && n !== SURUM).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(SURUM).then(c => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
