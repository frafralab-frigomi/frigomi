/* FrigoMì service worker — uso offline. Cambia VERSION per forzare un aggiornamento della cache. */
const VERSION='frigomi-v5';
const SHELL=['./','index.html','notifiche.html','manifest.webmanifest','firebase-config.js','icon-192.png','icon-512.png','apple-touch-icon.png','logo.jpg','vinc.jpg','peppe.jpg'];
const CDN=['https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js','https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js','https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js','https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/tesseract.min.js'];
const BYPASS=/(^|\.)(firestore|identitytoolkit|securetoken|firebaseinstallations)\.googleapis\.com$|^(it|world)\.openfoodfacts\.org$/;

self.addEventListener('install',e=>{
  e.waitUntil((async()=>{
    const c=await caches.open(VERSION);
    await Promise.allSettled([...SHELL,...CDN].map(u=>c.add(u)));
    self.skipWaiting();
  })());
});
self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    for(const k of await caches.keys())if(k!==VERSION)await caches.delete(k);
    await self.clients.claim();
  })());
});
const ok=r=>r&&(r.ok||r.type==='opaque');
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url);if(BYPASS.test(u.hostname))return;
  if(u.searchParams.has('_'))return; // controllo nuova versione: va dritto in rete
  const same=u.origin===location.origin;
  if(r.mode==='navigate'||(same&&/\.(html|js|webmanifest)$/.test(u.pathname))){
    // rete per prima (così gli aggiornamenti arrivano), cache come riserva
    e.respondWith((async()=>{
      try{const n=await fetch(r,{cache:'no-cache'});if(ok(n)){const c=await caches.open(VERSION);c.put(r,n.clone())}return n}
      catch(_){return (await caches.match(r,{ignoreSearch:true}))||(await caches.match('index.html'))||Response.error()}
    })());
    return;
  }
  // tutto il resto: dalla cache subito, e aggiorna in background
  e.respondWith((async()=>{
    const c=await caches.open(VERSION),hit=await c.match(r,{ignoreSearch:true});
    const net=fetch(r).then(n=>{if(ok(n))c.put(r,n.clone());return n}).catch(()=>null);
    return hit||(await net)||Response.error();
  })());
});

/* ---- notifiche push (le manda GitHub Actions alle 19:00) ---- */
self.addEventListener('push',e=>{
  let d={};try{d=e.data?e.data.json():{}}catch(_){d={body:e.data?e.data.text():''}}
  e.waitUntil(self.registration.showNotification(d.title||'🍽️ FrigoMì',{
    body:d.body||'Hai prodotti da usare',icon:'icon-192.png',badge:'icon-192.png',
    tag:d.tag||'frigomi-scadenze',renotify:true,data:{url:d.url||'./'}}));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  e.waitUntil((async()=>{
    const all=await clients.matchAll({type:'window',includeUncontrolled:true});
    for(const c of all){if('focus' in c){await c.focus();return}}
    await clients.openWindow((e.notification.data&&e.notification.data.url)||'./');
  })());
});
