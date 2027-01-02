self.addEventListener('install',()=>self.skipWaiting())
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('push',e=>{
  const {title,body,tag}=e.data.json()
  e.waitUntil(self.registration.showNotification(title,{body,tag,icon:'/vigie/192.png'}))
})
self.addEventListener('notificationclick',e=>{
  e.notification.close()
  e.waitUntil(clients.openWindow('/vigie/#alertes'))
})
