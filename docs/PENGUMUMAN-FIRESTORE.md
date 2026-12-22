# Integrasi Pengumuman: Panduan FE dan Mobile

Panduan ini untuk developer **aplikasi mobile nasabah** (React Native),
**web nasabah** (React), dan **panel admin web** (React). Isinya: dari mana data
pengumuman dibaca, cara menampilkannya secara real-time, cara menerima push,
dan cara admin mengelolanya lewat API.

Pengumuman disimpan di **Cloud Firestore** (proyek Firebase `bhap-3aa54`,
koleksi `announcements`), bukan di database Oracle. Admin menulis lewat API
bhap-api; aplikasi nasabah membaca langsung dari Firestore.

Kontrak API lengkap ada di [API-BHAP.md](API-BHAP.md) grup **R**. Contoh
request siap pakai ada di Postman, folder **R Pengumuman**.

---

## Daftar isi

1. [Ringkasan per tim](#1-ringkasan-per-tim)
2. [Alur data](#2-alur-data)
3. [Data pengumuman](#3-data-pengumuman)
4. [Aturan tampil (wajib sama di semua klien)](#4-aturan-tampil-wajib-sama-di-semua-klien)
5. [Memasang Firebase di aplikasi](#5-memasang-firebase-di-aplikasi)
6. [Membaca pengumuman secara real-time](#6-membaca-pengumuman-secara-real-time)
7. [Push notification pengumuman](#7-push-notification-pengumuman)
8. [Tanpa Firebase SDK: lewat API](#8-tanpa-firebase-sdk-lewat-api)
9. [Panel admin: mengelola pengumuman](#9-panel-admin-mengelola-pengumuman)
10. [Daftar error](#10-daftar-error)
11. [Cara menguji](#11-cara-menguji)
12. [Masalah yang sering terjadi](#12-masalah-yang-sering-terjadi)
13. [Daftar periksa sebelum rilis](#13-daftar-periksa-sebelum-rilis)

---

## 1. Ringkasan per tim

| Tim | Yang dikerjakan | Bagian |
|---|---|---|
| **Mobile nasabah** (React Native) | Baca Firestore real-time dengan React Native Firebase, berlangganan topik push `announcements`, buka detail saat push diketuk | 4, 5, 6, 7 |
| **Web nasabah** (React) | Baca Firestore real-time dengan Firebase JS SDK (disarankan), atau API R1/R2 | 4, 5, 6 atau 8 |
| **Panel admin web** (React) | Daftar, buat, ubah, nonaktifkan, hapus lewat API R1–R5 dengan token ADMIN | 9, 10 |

Hal yang **tidak perlu** dilakukan aplikasi:

- **Tidak perlu login Firebase.** Pengumuman aktif boleh dibaca siapa saja.
- **Tidak bisa menulis ke Firestore.** Semua penulisan dari aplikasi ditolak;
  perubahan hanya lewat API admin.
- **Tidak perlu memanggil FCM.** Backend yang mengirim push.

---

## 2. Alur data

```text
Panel admin ──POST/PATCH /announcements──► bhap-api ──► Firestore: announcements/{id}
                                              │                   │
                                              │                   └─► aplikasi yang sedang terbuka
                                              │                       (listener real-time, ± 1 detik)
                                              │
                                              └─► notification-service ──► FCM topik "announcements"
                                                                              └─► HP yang aplikasinya tertutup
```

| Situasi nasabah | Yang terjadi |
|---|---|
| Sedang membuka layar pengumuman | Daftar berubah sendiri tanpa refresh |
| Aplikasi terbuka di layar lain | Push diterima di foreground; tampilkan banner in-app (bagian 7) |
| Aplikasi tertutup | Push muncul di notifikasi sistem; diketuk → buka detail |
| Admin menonaktifkan atau menghapus | Pengumuman hilang dari daftar tanpa refresh |
| Sedang offline | Pengumuman yang pernah dimuat tetap tampil dari cache |

Push hanya dikirim saat admin **menerbitkan** pengumuman (atau sengaja
mengirim ulang). Mengubah teks pengumuman tidak mengirim push lagi.

---

## 3. Data pengumuman

### Di Firestore

Koleksi `announcements`. Id dokumen dibuat Firestore, 20 karakter huruf dan
angka, misalnya `mb2nloAnYH6EKfJWpHrD`.

| Field | Tipe | Isi |
|---|---|---|
| `title` | string | Judul, 3–120 karakter |
| `body` | string | Isi, 10–2000 karakter. Teks biasa, boleh berisi baris baru (`\n`). Bukan HTML atau Markdown |
| `category` | string | `INFO`, `PROMO`, atau `MAINTENANCE` |
| `isPinned` | boolean | `true` = tampilkan paling atas |
| `isActive` | boolean | Hanya dokumen `true` yang bisa dibaca aplikasi |
| `publishedAt` | timestamp | Waktu pertama kali tampil. Pakai ini sebagai tanggal pengumuman |
| `expiresAt` | timestamp atau `null` | Batas tampil. `null` = tanpa batas |
| `createdAt` | timestamp | Waktu dibuat admin |
| `updatedAt` | timestamp atau `null` | Waktu terakhir diubah |

Dokumen tidak memuat data pribadi apa pun.

### Lewat API (R1–R5)

Bentuknya sama, dengan dua perbedaan:

- Id ada di field `announcementId` (di Firestore, id adalah id dokumen).
- Waktu berupa string ISO-8601 UTC, misalnya `"2026-12-22T02:19:46.944Z"`
  (di Firestore berupa `Timestamp`).

Respons untuk publik hanya memuat `announcementId`, `title`, `body`,
`category`, `isPinned`, `publishedAt`, `expiresAt`. Dengan token ADMIN, juga
`isActive`, `createdAt`, `updatedAt`, dan pada R3/R4 `pushQueued`.

### Label kategori

Saran tampilan. Kategori yang belum dikenal aplikasi perlakukan sebagai `INFO`,
karena kategori baru bisa ditambah nanti.

| `category` | Label | Pemakaian |
|---|---|---|
| `INFO` | Info | Informasi umum, misalnya jadwal libur cabang |
| `PROMO` | Promo | Promo bunga atau program KPR |
| `MAINTENANCE` | Pemeliharaan | Gangguan atau jadwal pemeliharaan layanan |

---

## 4. Aturan tampil (wajib sama di semua klien)

API R1 sudah menerapkan aturan ini. Kalau membaca Firestore langsung, aplikasi
harus menerapkannya sendiri:

1. **Query wajib memakai `where("isActive", "==", true)`.** Aturan keamanan
   Firestore hanya mengizinkan dokumen aktif. Query tanpa filter ini ditolak
   seluruhnya (`PERMISSION_DENIED`), bukan hanya dokumen nonaktifnya.
2. **Buang yang sudah kedaluwarsa** (`expiresAt` sudah lewat). Saring ulang
   juga saat layar dibuka kembali, karena listener hanya bereaksi saat data
   berubah, bukan saat waktu berlalu.
3. **Urutkan:** `isPinned` dulu, lalu `publishedAt` terbaru.
4. **Batasi 50** pengumuman terbaru.
5. **Tampilkan `body` sebagai teks biasa** dan pertahankan baris barunya.
   Jangan render sebagai HTML.
6. **Tanggal:** tampilkan `publishedAt` dalam zona waktu perangkat, misalnya
   "22 Des 2026".

---

## 5. Memasang Firebase di aplikasi

Proyek Firebase: **`bhap-3aa54`**. Ini proyek yang sama dengan push status
pengajuan, jadi aplikasi yang sudah memasang FCM tinggal menambah Firestore.

### Mobile (React Native)

Pakai [React Native Firebase](https://rnfirebase.io) dengan API modular
(gaya import yang sama dengan Firebase JS SDK di web):

```bash
npm install @react-native-firebase/app @react-native-firebase/firestore @react-native-firebase/messaging
cd ios && pod install
```

| Platform | File konfigurasi |
|---|---|
| Android | `android/app/google-services.json`. File proyek `bhap-3aa54` sudah ada di root repo backend |
| iOS | `ios/<NamaApp>/GoogleService-Info.plist`, unduh dari Firebase Console → Project settings → Your apps |

Kalau memakai **Expo**: React Native Firebase butuh development build (`npx
expo prebuild` atau EAS Build) dengan config plugin `@react-native-firebase/app`.
Tidak bisa dijalankan di Expo Go.

### Web (React)

```bash
npm install firebase
```

Ambil `firebaseConfig` dari Firebase Console → Project settings → Your apps →
Web app. Kalau belum ada Web app, daftarkan dulu.

```js
// src/firebase.js
import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: 'bhap-3aa54.firebaseapp.com',
  projectId: 'bhap-3aa54',
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const db = getFirestore(initializeApp(firebaseConfig));
```

Nilai `firebaseConfig` dan `google-services.json` bukan rahasia (memang ikut
terkirim ke aplikasi). Yang rahasia adalah file **service account** milik
backend; file itu tidak pernah dibutuhkan aplikasi.

---

## 6. Membaca pengumuman secara real-time

Query yang dipakai:

```text
announcements
  where isActive == true
  orderBy publishedAt desc
  limit 50
```

lalu aplikasi menyaring `expiresAt` dan mengurutkan `isPinned`. Query ini butuh
index komposit `isActive` + `publishedAt` yang sudah dibuat backend.

### Logika bersama (React Native dan React)

Aturan bagian 4 cukup ditulis sekali dan dipakai kedua aplikasi:

```js
// announcements.js — tanpa import Firebase, bisa dipakai RN dan web.
export const ANNOUNCEMENT_QUERY_LIMIT = 50;

const CATEGORY_LABELS = { INFO: 'Info', PROMO: 'Promo', MAINTENANCE: 'Pemeliharaan' };
export const categoryLabel = (category) => CATEGORY_LABELS[category] ?? CATEGORY_LABELS.INFO;

/** Dokumen Firestore -> objek tampilan. Timestamp diubah menjadi Date. */
export function toAnnouncement(doc) {
  const d = doc.data() ?? {};
  return {
    id: doc.id,
    title: d.title ?? '',
    body: d.body ?? '',
    category: d.category ?? 'INFO',
    isPinned: d.isPinned === true,
    publishedAt: d.publishedAt?.toDate() ?? null,
    expiresAt: d.expiresAt?.toDate() ?? null,
  };
}

/** Buang yang kedaluwarsa, lalu disematkan dulu (urutan publishedAt tetap). */
export function visibleAnnouncements(items, now = new Date()) {
  return items
    .filter((a) => !a.expiresAt || a.expiresAt > now)
    .sort((a, b) => Number(b.isPinned) - Number(a.isPinned)); // sort JS stabil
}
```

### Mobile (React Native)

```js
// useAnnouncements.native.js
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import {
  getFirestore, collection, query, where, orderBy, limit, onSnapshot,
} from '@react-native-firebase/firestore';
import { toAnnouncement, visibleAnnouncements, ANNOUNCEMENT_QUERY_LIMIT } from './announcements';

export function useAnnouncements() {
  const [all, setAll] = useState([]);
  const [error, setError] = useState(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const q = query(
      collection(getFirestore(), 'announcements'),
      where('isActive', '==', true),
      orderBy('publishedAt', 'desc'),
      limit(ANNOUNCEMENT_QUERY_LIMIT),
    );
    // onSnapshot mengembalikan fungsi berhenti: dipanggil saat komponen dilepas.
    return onSnapshot(
      q,
      (snap) => { setAll(snap.docs.map(toAnnouncement)); setError(null); },
      (err) => setError(err), // data terakhir tetap tampil
    );
  }, []);

  // Saring ulang kedaluwarsa saat aplikasi kembali ke depan.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNow(new Date());
    });
    return () => sub.remove();
  }, []);

  return { items: visibleAnnouncements(all, now), error };
}
```

```jsx
function AnnouncementScreen({ navigation }) {
  const { items, error } = useAnnouncements();
  return (
    <FlatList
      data={items}
      keyExtractor={(a) => a.id}
      ListHeaderComponent={error ? <Text>Pengumuman belum bisa dimuat.</Text> : null}
      renderItem={({ item }) => (
        <Pressable onPress={() => navigation.navigate('AnnouncementDetail', { id: item.id })}>
          <Text>{item.isPinned ? '📌 ' : ''}{categoryLabel(item.category)}</Text>
          <Text>{item.title}</Text>
          <Text numberOfLines={2}>{item.body}</Text>
        </Pressable>
      )}
    />
  );
}
```

`<Text>` sudah menampilkan baris baru di `body` apa adanya. React Native
Firebase menyimpan cache di HP, jadi pengumuman tetap tampil saat offline.

### Web (React)

```js
// useAnnouncements.js
import { useEffect, useState } from 'react';
import { collection, query, where, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { toAnnouncement, visibleAnnouncements, ANNOUNCEMENT_QUERY_LIMIT } from './announcements';

export function useAnnouncements() {
  const [all, setAll] = useState([]);
  const [error, setError] = useState(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const q = query(
      collection(db, 'announcements'),
      where('isActive', '==', true),
      orderBy('publishedAt', 'desc'),
      limit(ANNOUNCEMENT_QUERY_LIMIT),
    );
    return onSnapshot(
      q,
      (snap) => { setAll(snap.docs.map(toAnnouncement)); setError(null); },
      (err) => setError(err),
    );
  }, []);

  // Saring ulang kedaluwarsa saat tab kembali dibuka.
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && setNow(new Date());
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  return { items: visibleAnnouncements(all, now), error };
}
```

```jsx
function AnnouncementList() {
  const { items, error } = useAnnouncements();
  if (error) return <p>Pengumuman belum bisa dimuat.</p>;
  return (
    <ul>
      {items.map((a) => (
        <li key={a.id}>
          <span>{a.isPinned ? '📌 ' : ''}{categoryLabel(a.category)}</span>
          <h3>{a.title}</h3>
          {/* pre-line: baris baru di body tetap tampil, tanpa dangerouslySetInnerHTML */}
          <p style={{ whiteSpace: 'pre-line' }}>{a.body}</p>
          <time dateTime={a.publishedAt?.toISOString()}>
            {a.publishedAt?.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
          </time>
        </li>
      ))}
    </ul>
  );
}
```

Jangan render `body` dengan `dangerouslySetInnerHTML`. Di web, cache offline
tidak aktif secara default; aktifkan `persistentLocalCache` saat
`initializeFirestore` kalau dibutuhkan.

### Detail pengumuman

Dipakai saat item diketuk atau saat push dibuka (bagian 7):

```js
// RN: dari '@react-native-firebase/firestore'; web: dari 'firebase/firestore' + db
import { getFirestore, doc, getDoc } from '@react-native-firebase/firestore';

export async function fetchAnnouncement(id) {
  try {
    const snap = await getDoc(doc(getFirestore(), 'announcements', id));
    // exists() di API modular; versi lama React Native Firebase memakai properti exists.
    const exists = typeof snap.exists === 'function' ? snap.exists() : snap.exists;
    if (!exists) return null;
    const a = toAnnouncement(snap);
    return visibleAnnouncements([a]).length ? a : null;
  } catch (err) {
    // Dokumen nonaktif ditolak aturan keamanan: sama dengan "tidak ditemukan".
    if (err.code === 'permission-denied' || err.code === 'firestore/permission-denied') return null;
    throw err;
  }
}
```

`null` berarti pengumuman sudah tidak tersedia: arahkan ke daftar.

---

## 7. Push notification pengumuman

Push pengumuman hanya untuk **aplikasi mobile**. Web nasabah cukup memakai
listener real-time di bagian 6.

### Izin dan berlangganan topik

Panggil sekali saat aplikasi dibuka. Tidak perlu login, dan tetap berlangganan
walau nasabah logout, karena pengumuman bersifat publik.

```js
// pushSetup.js
import { PermissionsAndroid, Platform } from 'react-native';
import {
  getMessaging, requestPermission, subscribeToTopic, AuthorizationStatus,
} from '@react-native-firebase/messaging';

export async function setupAnnouncementPush() {
  const messaging = getMessaging();

  // Android 13+ butuh izin POST_NOTIFICATIONS agar push tampil.
  if (Platform.OS === 'android' && Platform.Version >= 33) {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  }
  if (Platform.OS === 'ios') {
    const status = await requestPermission(messaging);
    if (status === AuthorizationStatus.DENIED) return;
  }

  await subscribeToTopic(messaging, 'announcements');
}
```

Push status pengajuan memakai token per HP yang didaftarkan lewat `POST
/devices` (lihat [PUSH-NOTIFICATION-MOBILE.md](PUSH-NOTIFICATION-MOBILE.md)).
Keduanya bisa dipasang bersamaan di `setupAnnouncementPush` atau di fungsi
setup push yang sudah ada.

Kalau aplikasi punya pengaturan "Terima pengumuman", panggil
`unsubscribeFromTopic(messaging, 'announcements')` saat nasabah mematikannya.

### Isi push

```json
{
  "notification": {
    "title": "Libur Natal",
    "body": "Cabang tutup tanggal 25 Desember. Pengajuan online tetap jalan."
  },
  "data": {
    "type": "ANNOUNCEMENT",
    "announcementId": "mb2nloAnYH6EKfJWpHrD",
    "category": "INFO"
  }
}
```

- `body` dipendekkan menjadi paling banyak 150 karakter. Isi lengkap dibaca
  dari Firestore dengan `announcementId`.
- Semua nilai `data` berupa string (aturan FCM).
- Aplikasi juga menerima push status pengajuan. Bedakan lewat `data.type`:
  `ANNOUNCEMENT` atau `APPLICATION_STATUS`. Abaikan `type` yang belum dikenal.
- Push pengumuman **tidak** masuk kotak notifikasi `GET /notifications` (N1).
  Kotak itu khusus notifikasi pengajuan milik nasabah.

### Menangani push

| Kondisi aplikasi | Yang menampilkan | Fungsi React Native Firebase |
|---|---|---|
| Tertutup, lalu dibuka dari push | Sistem operasi | `getInitialNotification` |
| Background, push diketuk | Sistem operasi | `onNotificationOpenedApp` |
| Foreground | **Tidak ada**, kecuali aplikasi menampilkan sendiri | `onMessage`: tampilkan banner in-app. Daftar sudah ter-update sendiri lewat listener |

```js
// usePushNavigation.js — pasang sekali di komponen akar, di dalam NavigationContainer.
import { useEffect } from 'react';
import {
  getMessaging, getInitialNotification, onNotificationOpenedApp, onMessage,
} from '@react-native-firebase/messaging';

function openFromPush(navigation, message) {
  const data = message?.data ?? {};
  if (data.type === 'ANNOUNCEMENT' && data.announcementId) {
    navigation.navigate('AnnouncementDetail', { id: data.announcementId });
  }
  // data.type === 'APPLICATION_STATUS' → lihat PUSH-NOTIFICATION-MOBILE.md
}

export function usePushNavigation(navigation, showBanner) {
  useEffect(() => {
    const messaging = getMessaging();

    getInitialNotification(messaging).then((m) => m && openFromPush(navigation, m));
    const offOpened = onNotificationOpenedApp(messaging, (m) => openFromPush(navigation, m));
    const offForeground = onMessage(messaging, (m) => {
      if (m.data?.type === 'ANNOUNCEMENT') {
        showBanner(`Pengumuman baru: ${m.notification?.title ?? ''}`, () => openFromPush(navigation, m));
      }
    });

    return () => { offOpened(); offForeground(); };
  }, [navigation, showBanner]);
}
```

Di layar detail, panggil `fetchAnnouncement(id)` (bagian 6). Kalau hasilnya
`null` (dihapus, dinonaktifkan, atau kedaluwarsa), arahkan ke daftar
pengumuman.

`getInitialNotification` di Android hanya mengembalikan push yang sama satu
kali, dan bisa `null` kalau dipanggil sebelum activity siap. Panggil setelah
navigasi siap (misalnya di `onReady` milik `NavigationContainer`).

---

## 8. Tanpa Firebase SDK: lewat API

Untuk klien yang tidak memasang Firebase. Datanya sama dan aturan bagian 4
sudah diterapkan server, tetapi **tidak real-time**: muat ulang saat layar
dibuka dan saat pull-to-refresh.

Base URL: gateway, misalnya `http://localhost:8080/api/v1` (dev). Tanpa token.

### R1 · `GET /announcements`

```json
{
  "data": [
    {
      "announcementId": "mb2nloAnYH6EKfJWpHrD",
      "title": "Libur Natal",
      "body": "Cabang tutup tanggal 25 Desember. Pengajuan online tetap jalan.",
      "category": "INFO",
      "isPinned": true,
      "publishedAt": "2026-12-22T02:19:46.944Z",
      "expiresAt": null
    }
  ]
}
```

Sudah tersaring (aktif, belum kedaluwarsa) dan terurut. Tanpa paginasi.

### R2 · `GET /announcements/{announcementId}`

Satu item dengan bentuk yang sama. 404 `NOT_FOUND` bila tidak ada, nonaktif,
atau kedaluwarsa.

---

## 9. Panel admin: mengelola pengumuman

Semua request memakai header `Authorization: Bearer <accessToken ADMIN>`.
Token peran lain mendapat 403 `ROLE_FORBIDDEN`.

### R1 · Daftar untuk admin

`GET /announcements?includeInactive=true`

Termasuk yang nonaktif dan kedaluwarsa, dengan field tambahan:

```json
{
  "data": [
    {
      "announcementId": "mb2nloAnYH6EKfJWpHrD",
      "title": "Libur Natal",
      "body": "Cabang tutup tanggal 25 Desember. Pengajuan online tetap jalan.",
      "category": "INFO",
      "isPinned": true,
      "publishedAt": "2026-12-22T02:19:46.944Z",
      "expiresAt": null,
      "isActive": true,
      "createdAt": "2026-12-22T02:19:46.944Z",
      "updatedAt": null
    }
  ]
}
```

Saran kolom status di tabel admin:

| Kondisi | Status |
|---|---|
| `isActive: false` | Nonaktif |
| `isActive: true` dan `expiresAt` sudah lewat | Kedaluwarsa |
| Selain itu | Tayang |

### R3 · Buat pengumuman

`POST /announcements`

```json
{
  "title": "Libur Natal",
  "body": "Cabang tutup tanggal 25 Desember. Pengajuan online tetap jalan.",
  "category": "INFO",
  "isPinned": true,
  "isActive": true,
  "expiresAt": null,
  "notify": true
}
```

| Field | Wajib | Aturan | Default |
|---|---|---|---|
| `title` | ya | 3–120 karakter | |
| `body` | ya | 10–2000 karakter, teks biasa | |
| `category` | | `INFO`, `PROMO`, `MAINTENANCE` | `INFO` |
| `isPinned` | | boolean | `false` |
| `isActive` | | boolean. `false` = simpan sebagai draf | `true` |
| `expiresAt` | | ISO-8601 **dengan zona waktu**, harus di masa depan, atau `null` | `null` |
| `notify` | | boolean. Kirim push ke semua HP | `true` |

Respons 201 = item versi admin ditambah `pushQueued`:

```json
{
  "data": {
    "announcementId": "mb2nloAnYH6EKfJWpHrD",
    "title": "Libur Natal",
    "body": "Cabang tutup tanggal 25 Desember. Pengajuan online tetap jalan.",
    "category": "INFO",
    "isPinned": true,
    "publishedAt": "2026-12-22T02:19:46.944Z",
    "expiresAt": null,
    "isActive": true,
    "createdAt": "2026-12-22T02:19:46.944Z",
    "updatedAt": null,
    "pushQueued": true
  }
}
```

| `pushQueued` | Arti | Pesan untuk admin |
|---|---|---|
| `true` | Push sedang dikirim ke semua HP | "Pengumuman diterbitkan dan dikirim ke aplikasi." |
| `false` | Tidak ada push: nonaktif, `notify: false`, atau gagal dicatat | "Pengumuman disimpan tanpa notifikasi." |

Pengumuman tetap tersimpan walaupun `pushQueued` bernilai `false`.

**Mengisi `expiresAt` dari input tanggal.** `<input type="datetime-local">`
tidak punya zona waktu, jadi ubah dulu ke ISO:

```js
// "2027-01-05T23:59" (waktu lokal browser) → "2027-01-05T16:59:00.000Z"
const expiresAt = form.expiresAt ? new Date(form.expiresAt).toISOString() : null;
```

String tanpa zona waktu seperti `"2027-01-05T23:59"` ditolak 400.

**Konfirmasi sebelum kirim.** Dengan `notify: true`, push langsung sampai ke
semua HP nasabah dan tidak bisa ditarik. Tampilkan dialog konfirmasi sebelum
menerbitkan.

### Contoh React: memanggil API admin

```js
// adminAnnouncements.js
const API = import.meta.env.VITE_API_BASE_URL; // mis. http://localhost:8080/api/v1

async function call(method, path, token, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (res.status === 204) return null;
  const json = await res.json();
  if (!res.ok) throw Object.assign(new Error(json.error.message), { status: res.status, ...json.error });
  return json.data;
}

export const listAll = (token) => call('GET', '/announcements?includeInactive=true', token);
export const create = (token, data) => call('POST', '/announcements', token, data);
export const update = (token, id, patch) => call('PATCH', `/announcements/${id}`, token, patch);
export const remove = (token, id) => call('DELETE', `/announcements/${id}`, token);

/** Error 400 -> { title: '…', expiresAt: '…', _form: '…' } untuk ditampilkan di form. */
export function fieldErrors(error) {
  const out = {};
  for (const d of error.details ?? []) {
    // R4 tanpa perubahan memberi field "body" = seluruh body request, bukan isi pengumuman.
    const key = d.message === 'Kirim minimal satu field yang diubah.' ? '_form' : d.field;
    out[key] ??= d.message;
  }
  if (!error.details) out._form = error.message;
  return out;
}
```

```jsx
async function onSubmit(form) {
  if (form.notify && !window.confirm('Push akan dikirim ke semua HP nasabah. Lanjutkan?')) return;
  try {
    const saved = await create(token, {
      title: form.title,
      body: form.body,
      category: form.category,
      isPinned: form.isPinned,
      isActive: form.isActive,
      expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
      notify: form.notify,
    });
    toast(saved.pushQueued ? 'Pengumuman diterbitkan dan dikirim ke aplikasi.' : 'Pengumuman disimpan tanpa notifikasi.');
  } catch (err) {
    if (err.status === 400) setErrors(fieldErrors(err));
    else toast(err.message); // 401 → refresh token; 403, 503 → tampilkan pesan
  }
}
```

Panel admin tidak perlu Firebase SDK: cukup API di atas. Kalau ingin tabel
admin ikut berubah saat admin lain mengedit, muat ulang daftar setelah setiap
simpan atau secara berkala; listener Firestore tidak bisa dipakai karena aturan
keamanan menolak membaca pengumuman nonaktif.

### R4 · Ubah pengumuman

`PATCH /announcements/{announcementId}`

Kirim hanya field yang berubah (field R3, semua opsional), minimal satu
selain `notify`.

| Kebutuhan admin | Body |
|---|---|
| Ubah teks | `{ "title": "…", "body": "…" }` |
| Nonaktifkan (sembunyikan) | `{ "isActive": false }` |
| Terbitkan draf + kirim push | `{ "isActive": true, "notify": true }` |
| Kirim ulang push | `{ "isPinned": true, "notify": true }` (harus ada satu field lain) |
| Hapus batas tampil | `{ "expiresAt": null }` |

- `notify` default `false` di R4, jadi mengubah teks tidak mengirim push lagi.
- `publishedAt` diisi saat pertama kali aktif dan tidak berubah sesudahnya.
- Respons 200 sama seperti R3, termasuk `pushQueued`.

### R5 · Hapus pengumuman

`DELETE /announcements/{announcementId}` → 204 tanpa body. Langsung hilang
dari aplikasi. Untuk menyembunyikan sementara, pakai R4 `{ "isActive": false }`.

---

## 10. Daftar error

Bentuk error sama dengan endpoint lain:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "title minimal 3 karakter.",
    "details": [{ "field": "title", "issue": "too_small", "message": "title minimal 3 karakter." }],
    "traceId": "a9bd6022b9d0ec5eb71a21e0b5dea73a"
  }
}
```

| HTTP | `code` | Kapan | Tindakan klien |
|---|---|---|---|
| 400 | `VALIDATION_FAILED` | Isian tidak sesuai | Tampilkan `details[].message` di field `details[].field` |
| 401 | `TOKEN_MISSING` / `TOKEN_EXPIRED` / `TOKEN_INVALID` | Token admin tidak ada, habis, atau tidak sah | Refresh token atau login ulang |
| 403 | `ROLE_FORBIDDEN` | Bukan ADMIN | Sembunyikan menu admin pengumuman |
| 404 | `NOT_FOUND` | Pengumuman tidak ada (R2: juga nonaktif/kedaluwarsa) | Kembali ke daftar |
| 503 | `SERVICE_UNAVAILABLE` | Firestore belum dikonfigurasi atau sedang gangguan | Tampilkan `message`, coba lagi nanti |

Catatan `details[].field`:

- Biasanya nama field body request, misalnya `title` atau `expiresAt`.
- Nilai `"body"` dengan pesan "Kirim minimal satu field yang diubah." berarti
  **body request secara keseluruhan** (R4 tanpa perubahan), bukan field `body`
  pengumuman. Tampilkan sebagai pesan umum di form.

Pesan validasi yang mungkin muncul:

| Field | Pesan |
|---|---|
| `title` | "title minimal 3 karakter." / "title maksimal 120 karakter." |
| `body` (field isi) | "body minimal 10 karakter." / "body maksimal 2000 karakter." |
| `category` | "category harus salah satu dari: INFO, PROMO, MAINTENANCE." |
| `expiresAt` | "Format waktu harus ISO 8601 dengan zona waktu." atau "expiresAt harus di masa depan." |
| `id` (path) | "Id pengumuman tidak valid." |

---

## 11. Cara menguji

1. **Panel admin:** jalankan folder Postman **R Pengumuman**, atau buat lewat
   panel dengan akun ADMIN dev (`admin@example.com`).
2. **Firebase Console** → Firestore → koleksi `announcements`: dokumen baru
   muncul.
3. **Real-time:** buka layar pengumuman di aplikasi, lalu buat pengumuman
   baru. Pengumuman muncul tanpa refresh.
4. **Nonaktifkan** lewat R4 `{ "isActive": false }`: pengumuman hilang dari
   aplikasi tanpa refresh.
5. **Push:** tutup aplikasi di HP yang sudah berlangganan topik, buat
   pengumuman dengan `notify: true`. Push muncul beberapa detik kemudian;
   ketuk dan pastikan detailnya terbuka.
6. **Kedaluwarsa:** buat pengumuman dengan `expiresAt` beberapa menit ke depan,
   tunggu lewat, lalu buka ulang layar. Pengumuman tidak tampil.

Gunakan judul berawalan `[UJI]` saat menguji di lingkungan bersama, lalu hapus
dengan R5. Push uji tetap terkirim ke semua HP yang berlangganan; pakai
`notify: false` kalau tidak perlu menguji push.

---

## 12. Masalah yang sering terjadi

| Gejala | Penyebab dan solusi |
|---|---|
| Query `PERMISSION_DENIED` | Query tanpa `where("isActive", "==", true)` |
| Query `FAILED_PRECONDITION` disertai tautan | Index belum siap. Laporkan ke tim backend (status index harus **Enabled**) |
| Daftar kosong padahal ada pengumuman | Aplikasi terhubung ke proyek Firebase lain; cek `project_id` = `bhap-3aa54` |
| Membuka detail dari push gagal `PERMISSION_DENIED` | Pengumuman sudah dinonaktifkan; buka daftar |
| Push tidak muncul | Belum `subscribeToTopic`, izin notifikasi ditolak (Android 13+, iOS), atau menguji di Expo Go / simulator iOS tanpa APNs |
| Push muncul dua kali | Jarang: backend mengirim ulang setelah restart di tengah pengiriman. Isinya sama, cukup abaikan |
| Pengumuman kedaluwarsa masih tampil | Aplikasi belum menyaring `expiresAt` (bagian 4) |
| Admin mendapat 503 | Firestore di backend belum dikonfigurasi atau gangguan; laporkan `traceId` ke tim backend |
| Admin mendapat 400 untuk `expiresAt` | Kirim ISO dengan zona waktu, misalnya hasil `toISOString()` |

---

## 13. Daftar periksa sebelum rilis

**Mobile nasabah**

- [ ] `@react-native-firebase/app`, `firestore`, `messaging` terpasang; config Android dan iOS dari proyek `bhap-3aa54`
- [ ] Query memakai `isActive == true`, `orderBy publishedAt desc`, `limit 50`
- [ ] `expiresAt` disaring, urutan `isPinned` dulu
- [ ] Listener dihentikan saat komponen dilepas (`return onSnapshot(...)` di `useEffect`)
- [ ] `body` tampil sebagai teks biasa dengan baris baru
- [ ] Izin notifikasi diminta (Android 13+ `POST_NOTIFICATIONS`, iOS `requestPermission`), lalu `subscribeToTopic('announcements')`
- [ ] `getInitialNotification` dan `onNotificationOpenedApp` membuka detail; `fetchAnnouncement` → `null` membuka daftar
- [ ] `onMessage` menampilkan banner in-app saat foreground
- [ ] `data.type` dibedakan dari push status pengajuan

**Web nasabah**

- [ ] `firebaseConfig` dari Web app proyek `bhap-3aa54`
- [ ] Aturan tampil bagian 4 diterapkan
- [ ] `onSnapshot` dihentikan saat komponen dilepas
- [ ] `body` dirender dengan `white-space: pre-line`, bukan `dangerouslySetInnerHTML`

**Panel admin**

- [ ] Hanya tampil untuk peran ADMIN
- [ ] Validasi form sama dengan tabel R3
- [ ] `expiresAt` dikirim dengan `toISOString()`
- [ ] Dialog konfirmasi sebelum menerbitkan dengan `notify: true`
- [ ] Pesan sesuai `pushQueued`
- [ ] Status Tayang / Nonaktif / Kedaluwarsa di tabel
- [ ] Error 400 tampil per field; `field: "body"` dari R4 tampil sebagai pesan umum

---

## Lampiran: untuk tim backend

Penyiapan sisi server (sekali per lingkungan):

1. Database Firestore `(default)` di proyek `bhap-3aa54`, sebaiknya lokasi
   `asia-southeast2` (Jakarta).
2. Aturan keamanan dan index dari folder `firebase/`
   (`firebase deploy --only firestore`), atau salin manual di Firebase Console.
3. `FIREBASE_SERVICE_ACCOUNT_FILE` di `.env` bhap-api menunjuk ke file service
   account (rahasia, diabaikan git). Kosong = R1–R5 menjawab 503, fitur lain
   tetap jalan. Kalau log menunjukkan `PERMISSION_DENIED`, beri peran
   **Cloud Datastore User** di Google Cloud IAM.
4. notification-service: `PUSH_PROVIDER=fcm`. Topik bisa diganti lewat
   `FCM_ANNOUNCEMENT_TOPIC` (default `announcements`); aplikasi harus
   berlangganan topik yang sama.
