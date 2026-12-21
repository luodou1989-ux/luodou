const CACHE = 'gongwen-app-67201a68fed625c1';
const FILES = ["./assets/index-DE2m4CBX.css","./assets/index-DI6OTyN7.js","./icon-192.png","./icon-512.png","./index.html","./manifest.webmanifest"];
const scope = self.registration.scope;
const resources = new Set(FILES.map(f => new URL(f,scope).href));
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('gongwen-app-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if(req.method !== 'GET' || !req.url.startsWith(scope)) return;
  if(req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(()=>caches.open(CACHE).then(c=>c.match(new URL('index.html',scope).href))));
  } else if(resources.has(req.url)) {
    event.respondWith(caches.open(CACHE).then(c=>c.match(req).then(hit=>hit||fetch(req))));
  }
});