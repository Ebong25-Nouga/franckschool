/* Notifications sur le téléphone (lot 6, décision 089).
 * Le serveur envoie { title, body, icon, data: { lien } } ; un toucher ouvre la bonne page. */
self.addEventListener('push', (event) => {
  let n = {};
  try {
    n = event.data ? event.data.json() : {};
  } catch {
    n = { body: event.data ? event.data.text() : '' }; // message mal formé : on montre quand même le texte
  }
  event.waitUntil(self.registration.showNotification(n.title || 'FRANCK SCHOOL', { body: n.body, icon: n.icon, data: n.data || {} }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const lien = (event.notification.data && event.notification.data.lien) || '';
  // Seulement une page de notre site (« /\\site » ou « //site » refusés).
  const accueil = self.registration.scope;
  const url = /^\/[a-z]/i.test(lien) ? new URL(lien, self.location.origin).href : accueil;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((fenetres) => {
      const ouverte = fenetres.find((f) => f.url.startsWith(self.location.origin));
      // Le site est déjà ouvert : on y va, sans ouvrir un nouvel onglet.
      if (ouverte) return ouverte.focus().then((f) => (f && 'navigate' in f ? f.navigate(url) : f));
      return self.clients.openWindow(url);
    }),
  );
});
