// Salin menjadi config.js (diabaikan git) lalu isi dari konsol Firebase.
// Dipakai halaman uji DAN service worker, jadi ditulis ke `self`.
//
// firebaseConfig : Project settings -> General -> Your apps -> (Web app) -> SDK setup and configuration
// vapidKey       : Project settings -> Cloud Messaging -> Web Push certificates -> Key pair
//
// Nilai-nilai ini bukan rahasia (memang ditaruh di halaman web), tetapi
// khusus proyek masing-masing, jadi tidak di-commit.
self.FIREBASE_CONFIG = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};

self.FIREBASE_VAPID_KEY = '';
