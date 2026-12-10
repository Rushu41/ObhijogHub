// Only the public shell and static assets are cached. Case, API, and shared evidence stay out of CacheStorage.
const assets = /* public build assets */ []
const CACHE = 'obhijughub-public-shell-v4:' + assets.join(':')
const SHELL = ['/', '/manifest.webmanifest', ...assets]
const SHARE_TTL_MS = 5 * 60 * 1000
const MAX_SHARED_BYTES = 25 * 1024 * 1024
const pendingShares = new Map()

function pruneShares() {
  const cutoff = Date.now() - SHARE_TTL_MS
  for (const [id, entry] of pendingShares) {
    if (entry.createdAt < cutoff) pendingShares.delete(id)
  }
}

function randomShareId() {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)))
  self.skipWaiting()
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('obhijughub-public-shell-') && key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', event => {
  const data = event.data
  if (!data || data.type !== 'obhijoghub.claim-share' || !event.ports || !event.ports[0]) return
  pruneShares()
  const id = typeof data.id === 'string' ? data.id : ''
  const entry = pendingShares.get(id)
  pendingShares.delete(id)
  if (!entry) {
    event.ports[0].postMessage({ ok: false, error: 'not_found' })
    return
  }
  const transfer = entry.fileBuffer ? [entry.fileBuffer] : []
  event.ports[0].postMessage({ ok: true, share: entry }, transfer)
})

async function handleShareTarget(request) {
  pruneShares()
  try {
    const form = await request.formData()
    const title = String(form.get('title') || '').slice(0, 300)
    const text = String(form.get('text') || '').slice(0, 12000)
    const url = String(form.get('url') || '').slice(0, 2000)
    const media = form.get('media')
    let fileName = null
    let fileType = null
    let fileBuffer = null
    if (media && typeof media === 'object' && 'arrayBuffer' in media && media.size > 0 && media.size <= MAX_SHARED_BYTES) {
      if (/^image\/(png|jpeg|jpg|webp)$/i.test(media.type || '')) {
        fileName = String(media.name || 'shared-screenshot.png').slice(0, 200)
        fileType = media.type
        fileBuffer = await media.arrayBuffer()
      }
    }
    const id = randomShareId()
    pendingShares.set(id, { title, text, url, fileName, fileType, fileBuffer, createdAt: Date.now() })
    return Response.redirect('/#capture-tool?share=' + encodeURIComponent(id), 303)
  } catch {
    return Response.redirect('/#capture-tool', 303)
  }
}

self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (url.origin === self.location.origin && request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(handleShareTarget(request))
    return
  }
  if (request.method !== 'GET' || request.headers.has('Authorization') || url.search || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/')))
    return
  }
  if (url.pathname.startsWith('/assets/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      caches.match(request).then(cached => cached || fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone()
          void caches.open(CACHE).then(cache => cache.put(request, copy))
        }
        return response
      })),
    )
  }
})
