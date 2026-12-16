// Le Saint Lait 1.19.0
/* Le Saint Lait — fonctionnement hors ligne. Changer VERSION à chaque mise à jour. */
const VERSION = 'saint-lait-1.19.0';
const FILES = ['./', 'index.html', 'config.js', 'core.js', 'scene.js', 'oms.js', 'bible.js', 'eveil.js', 'repas.js', 'sante.js', 'app.js', 'sync.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('saint-lait-') && k !== VERSION && k !== 'saint-lait-polices').map(k => caches.delete(k)))) /* uniquement nos anciens caches : l'appli sport vit à la même adresse */.then(() => self.clients.claim())); });
/* Une seule version à la fois sur cet appareil. Deux fenêtres de l'appli (plusieurs onglets, ou un onglet + l'appli installée) écrivent dans les mêmes données :
   si l'une est restée sur une ancienne version, elle efface en enregistrant ce qu'elle ne connaît pas. Dès qu'une fenêtre à jour s'ouvre, on demande donc leur version
   aux autres ; celles qui ne répondent pas la bonne (ou ne répondent pas du tout : version trop ancienne, onglet endormi) sont rechargées d'office.
   Une fenêtre seule n'est jamais rechargée de force : elle se met à jour d'elle-même, après la saisie en cours. */
const APPV = VERSION.replace('saint-lait-', ''); let reponses = {}, unifieEnCours = false;
async function unifie(demandeur) {
  if (unifieEnCours) return; unifieEnCours = true;
  try {
    const cs = (await self.clients.matchAll({ type: 'window' })).filter(c => c.id !== demandeur); if (!cs.length) return;
    reponses = {}; cs.forEach(c => { try { c.postMessage({ type: 'quelleVersion' }); } catch (e) {} });
    await new Promise(r => setTimeout(r, 3000));
    const encore = await self.clients.matchAll({ type: 'window' });
    await Promise.all(encore.filter(c => cs.some(x => x.id === c.id) && reponses[c.id] !== APPV).map(c => c.navigate(c.url).catch(() => {})));
  } finally { unifieEnCours = false; }
}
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
  if (e.data && e.data.type === 'maVersion' && e.source) { reponses[e.source.id] = e.data.v; return; }
  if (e.data && e.data.type === 'version' && e.data.v === APPV) { e.waitUntil(unifie(e.source && e.source.id)); return; }
  if (!e.data || e.data.type !== 'verifCache') return;
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(FILES.map(f => c.match(f, { ignoreSearch: true }).then(r => r || fetch(new Request(f, { cache: 'reload' })).then(n => { if (n.ok) return c.put(f, n); }).catch(() => {}))))));
});
