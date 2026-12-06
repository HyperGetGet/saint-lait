/* Le Saint Lait — fonctionnement hors ligne. Changer VERSION à chaque mise à jour. */
const VERSION = 'saint-lait-1.13.0';
const FILES = ['./', 'index.html', 'config.js', 'core.js', 'scene.js', 'oms.js', 'bible.js', 'eveil.js', 'repas.js', 'app.js', 'sync.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('saint-lait-') && k !== VERSION && k !== 'saint-lait-polices').map(k => caches.delete(k)))) /* uniquement nos anciens caches : l'appli sport vit à la même adresse */.then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com' || (u.hostname === 'www.gstatic.com' && u.pathname.startsWith('/firebasejs/'))) {
    e.respondWith(caches.open('saint-lait-polices').then(c => c.match(e.request).then(r => r || fetch(e.request).then(n => { c.put(e.request, n.clone()); return n; }).catch(() => new Response('', { status: 504 })))));
    return;
  }
  if (u.origin !== self.location.origin) return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true }).then(r => {
    /* 'no-cache' : on redemande toujours au serveur si le fichier a changé, sans attendre les 10 minutes de mémoire du navigateur. */
    const net = fetch(e.request, { cache: 'no-cache' }).then(n => { if (n.ok) c.put(e.request, n.clone()); return n; }).catch(() => r);
    return r || net;
  })));
});
/* Auto-réparation : une autre appli de la même adresse (sport) peut vider nos caches. À chaque ouverture, l'appli demande de remettre ce qui manque. */
self.addEventListener('message', e => {
  if (!e.data || e.data.type !== 'verifCache') return;
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(FILES.map(f => c.match(f, { ignoreSearch: true }).then(r => r || fetch(new Request(f, { cache: 'reload' })).then(n => { if (n.ok) return c.put(f, n); }).catch(() => {}))))));
});
