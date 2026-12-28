// Cache só da "casca" do app; dados sempre vêm do Supabase (banco único).
// Versão nova publicada = cache novo; o app avisa e atualiza sozinho.
const VERSION = '2026.12.28.12';
const CACHE = 'permanencia-ativa-' + VERSION;
const FILES = ['./', 'index.html', 'styles.css?v=' + VERSION, 'app.js?v=' + VERSION, 'extras.js?v=' + VERSION, 'extras-data.js?v=' + VERSION,
  'config.js', 'manifest.webmanifest', 'logo.webp', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'version.json'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // Supabase: sempre rede
  if (url.pathname.endsWith('version.json')) {
    e.respondWith(fetch(e.request, { cache: 'no-store' })); // versão: sempre rede
    return;
  }
  // Rede primeiro (versão nova entra na hora); cache só se estiver offline.
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request)));
});
