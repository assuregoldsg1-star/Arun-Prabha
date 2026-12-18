/* Assure Gold portal service worker: push notifications only (v2: tap opens the customer profile) */
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{
  let d={}; try{ d=e.data?e.data.json():{}; }catch(_){}
  e.waitUntil(self.registration.showNotification(d.title||'Assure Gold',{
    body:d.body||'', icon:'/assets/images/icon-192.png', badge:'/assets/images/icon-192.png',
    tag:d.tag||undefined, data:{url:d.url||'/portal.html'} }));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const url=new URL((e.notification.data&&e.notification.data.url)||'/portal.html',self.location.origin).href;
  e.waitUntil((async()=>{
    const all=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const c=all.find(x=>new URL(x.url).pathname.endsWith('/portal.html'));
    if(c){
      // reload the open portal at the customer's link, so it never shows a stale or frozen screen
      try{ const n=await c.navigate(url); if(n){ try{ await n.focus(); }catch(_){} return; } }catch(_){}
      try{ await c.focus(); c.postMessage({type:'open-log',url}); return; }catch(_){}
    }
    await self.clients.openWindow(url);
  })());
});
