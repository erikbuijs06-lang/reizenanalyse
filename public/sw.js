// Service worker: laat de app ook zonder internet openen en maakt herhaalbezoeken snel.
// Je eigen gegevens staan in IndexedDB en gaan hier nooit doorheen; alleen de app-bestanden worden bewaard.
// Per versie van de app een eigen opslag: bij een nieuwe versie (andere ?v= bij het registreren) wordt alles opnieuw
// opgehaald. Anders blijven bestanden met een vaste naam (spoornet, grenzen, wegennet) eeuwig de oude versie.
const CACHE = `mijn-reizen-${new URL(self.location).searchParams.get('v') || 'v3'}`
const BASE = new URL('./', self.location).pathname

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([BASE, `${BASE}manifest.webmanifest`, `${BASE}icon-192.png`])))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== 'mijn-reizen-gedeeld').map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  // Gedeeld vanuit een andere app (deelmenu van je telefoon): bestanden even bewaren en de app openen
  if (req.method === 'POST' && url.pathname === `${BASE}share-target`) {
    e.respondWith((async () => {
      const form = await req.formData()
      const cache = await caches.open('mijn-reizen-gedeeld')
      let i = 0
      for (const f of form.getAll('files')) {
        if (!(f instanceof File)) continue
        await cache.put(`${BASE}gedeeld/${Date.now()}-${i++}/${encodeURIComponent(f.name)}`, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name) } }))
      }
      return Response.redirect(`${BASE}?gedeeld=${i}`, 303)
    })())
    return
  }
  // Alleen eigen bestanden; kaarttegels, routeserver enz. gewoon via internet
  if (req.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return
  if (req.mode === 'navigate') {
    // De pagina zelf: eerst internet (dan krijg je updates), anders de bewaarde versie
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone()
      caches.open(CACHE).then((c) => c.put(BASE, copy))
      return res
    }).catch(() => caches.match(BASE)))
    return
  }
  // Scripts, grenzen, spoornet: eerst uit de cache (bestandsnamen met hash veranderen bij een update)
  e.respondWith(caches.match(req).then((hit) => hit ?? fetch(req).then((res) => {
    if (res.ok && (url.pathname.includes('/assets/') || /\.(json|png|svg|woff2?)$/.test(url.pathname))) {
      const copy = res.clone()
      caches.open(CACHE).then((c) => c.put(req, copy))
    }
    return res
  })))
})
