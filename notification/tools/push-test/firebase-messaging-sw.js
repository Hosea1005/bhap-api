/* global importScripts, firebase */
// Service worker FCM: menampilkan push saat tab uji tidak sedang aktif/terbuka.
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');
importScripts('./config.js');

firebase.initializeApp(self.FIREBASE_CONFIG);
const messaging = firebase.messaging();

// Push dengan field `notification` ditampilkan otomatis oleh SDK. Di sini
// hanya diteruskan ke tab uji yang terbuka supaya tercatat di daftar.
messaging.onBackgroundMessage(async (payload) => {
  const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const tab of tabs) tab.postMessage({ source: 'background', payload });
});

// Mengetuk notifikasi: buka/fokuskan halaman uji dengan applicationsId,
// meniru aplikasi mobile yang membuka detail pengajuan.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data?.FCM_MSG?.data ?? event.notification.data ?? {};
  const url = new URL('./', self.location.href);
  if (data.applicationsId) url.searchParams.set('applicationsId', data.applicationsId);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => {
      const tab = tabs.find((t) => t.url.startsWith(url.origin));
      return tab ? tab.focus().then(() => tab.navigate(url.href)) : self.clients.openWindow(url.href);
    })
  );
});
