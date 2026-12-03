const V='shifts-pro-v20';
self.addEventListener('install',e=>{self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET'||new URL(r.url).origin!==location.origin)return;
const net=fetch(r).then(res=>{if(res&&res.ok){const c=res.clone();caches.open(V).then(ch=>ch.put(r,c)).catch(()=>{})}return res});
const fb=()=>caches.match(r).then(m=>m||caches.match('./'));
/* network first, but if the network is slow (>1.5s) show the cached copy right away; the network keeps updating the cache */
e.respondWith(Promise.race([net.catch(fb),new Promise(res=>setTimeout(()=>{caches.match(r).then(m=>{if(m)res(m)})},1500))]));
e.waitUntil(net.catch(()=>{}))});
