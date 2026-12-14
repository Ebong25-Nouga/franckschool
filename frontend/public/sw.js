/* Notifications sur le téléphone (lot 6, décision 089).
 * Le serveur envoie { title, body, icon, data: { lien } } ; un toucher ouvre la bonne page. */
self.addEventListener('push', (event) => {
  const n = event.data ? event.data.json() : {};
  event.waitUntil(self.registration.showNotification(n.title || 'FRANCK SCHOOL', { body: n.body, icon: n.icon, data: n.data || {} }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const lien = (event.notification.data && event.notification.data.lien) || '/';
  // Seulement une page de notre site : jamais une adresse extérieure.
  const url = new URL(/^\/[a-z]/i.test(lien) ? lien : '/', self.location.origin).href; // « /\\site » ou « //site » refusés
  event.waitUntil(self.clients.openWindow(url));
});
