const CACHE_NAME='aharane-local-studio-shell-v28'
const APP_SHELL=["/aharane/studio/","/aharane/studio/index.html","/aharane/studio/styles.css","/aharane/studio/design.css","/aharane/studio/app.js","/aharane/studio/production-bridge.js","/aharane/studio/web-workspace.js","/aharane/studio/node-studio.js","/aharane/studio/product-core.js","/aharane/studio/product-ui.js","/aharane/studio/manifest.webmanifest","/aharane/studio/sw.js","/aharane/studio/recover.html","/aharane/studio/vendor/jszip.min.js","/aharane/studio/vendor/qrcode.min.js","/aharane/studio/fonts/instrument-sans-latin-600-normal.woff2","/aharane/studio/fonts/instrument-sans-latin-400-normal.woff2","/aharane/studio/fonts/bricolage-grotesque-latin-700-normal.woff2","/aharane/studio/fonts/bricolage-grotesque-latin-500-normal.woff2","/aharane/studio/fonts/open-sans-condensed-bold.woff2","/aharane/studio/icon.svg","/aharane/studio/icon-192.png","/aharane/studio/icon-512.png"]
const SOURCE_PATHS=new Map([["/aharane/studio/","index.html"],["/aharane/studio/index.html","index.html"],["/aharane/studio/styles.css","styles.css"],["/aharane/studio/design.css","design.css"],["/aharane/studio/app.js","app.js"],["/aharane/studio/production-bridge.js","production-bridge.js"],["/aharane/studio/web-workspace.js","web-workspace.js"],["/aharane/studio/node-studio.js","node-studio.js"],["/aharane/studio/product-core.js","product-core.js"],["/aharane/studio/product-ui.js","product-ui.js"],["/aharane/studio/manifest.webmanifest","manifest.webmanifest"],["/aharane/studio/vendor/jszip.min.js","vendor/jszip.min.js"],["/aharane/studio/vendor/qrcode.min.js","vendor/qrcode.min.js"]])
function readOverride(path){return new Promise(resolve=>{let req;try{req=indexedDB.open('aharane-local-studio',2)}catch{resolve(null);return}req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains('files'))db.createObjectStore('files',{keyPath:'path'});if(!db.objectStoreNames.contains('appOverrides'))db.createObjectStore('appOverrides',{keyPath:'path'})};req.onerror=()=>resolve(null);req.onsuccess=()=>{const db=req.result;if(!db.objectStoreNames.contains('appOverrides')){db.close();resolve(null);return}let g;try{g=db.transaction('appOverrides','readonly').objectStore('appOverrides').get(path)}catch{db.close();resolve(null);return}g.onsuccess=()=>{const v=g.result||null;db.close();resolve(v)};g.onerror=()=>{db.close();resolve(null)}}})}
function mime(p){return p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.css')?'text/css; charset=utf-8':p.endsWith('.js')?'text/javascript; charset=utf-8':p.endsWith('.webmanifest')?'application/manifest+json; charset=utf-8':'text/plain'}
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE_NAME).then(c=>c.addAll(APP_SHELL)).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('aharane-local-studio-shell-')&&k!==CACHE_NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim())))
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||!APP_SHELL.includes(url.pathname))return;
 event.respondWith((async()=>{
  const path=SOURCE_PATHS.get(url.pathname);
  if(path){
   const edit=await readOverride(path);
   if(typeof edit?.content==='string')return new Response(edit.content,{headers:{'Content-Type':mime(path),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  // Keep all files served by this controller on its installed release.
  // Cache lookups ignore version query strings used by the HTML shell.
  const cache=await caches.open(CACHE_NAME),installed=await cache.match(url.pathname);
  return installed||fetch(request);
 })());
});

self.addEventListener('message',e=>{if(e.data?.type==='ACTIVATE_UPDATE')self.skipWaiting()})
