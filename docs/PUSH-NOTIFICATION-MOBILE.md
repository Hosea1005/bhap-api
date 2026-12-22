# Integrasi Push Notification: Panduan Tim Mobile

Panduan ini untuk developer aplikasi mobile nasabah BHAP (Android dan iOS).
Isinya: apa yang perlu dipasang, kapan memanggil API, isi push yang akan
diterima, dan cara mengujinya. Detail endpoint lain ada di
[API-BHAP.md](API-BHAP.md).

**Ringkasnya, aplikasi hanya perlu melakukan tiga hal:**

1. Pasang Firebase Cloud Messaging (FCM) dan minta izin notifikasi.
2. Kirim token FCM ke backend dengan `POST /devices`: setelah login, setiap kali
   aplikasi dibuka, dan saat token berganti. Saat logout, hapus lewat
   `DELETE /devices/{pushToken}`.
3. Saat notifikasi diketuk, buka detail pengajuan `data.applicationsId`.

Backend yang menentukan kapan dan apa yang dikirim. Aplikasi tidak perlu
memanggil FCM atau APNs secara langsung.

---

## 1. Gambaran alur

```
 Aplikasi mobile                         Backend BHAP                         Firebase
 ───────────────                         ────────────                         ────────
 login (A2)
 ambil token FCM ──────────────────────► POST /devices  (N5)
                                          disimpan di gry_devices

                                          petugas mengubah status pengajuan
                                          bhap-api ─► RabbitMQ ─► notification-service
                                                                  │
                                                                  └──────────► FCM ──► (APNs untuk iOS)
 notifikasi muncul ◄──────────────────────────────────────────────────────────────────┘
 diketuk → buka detail pengajuan (GET /applications/{id})

 logout: DELETE /devices/{pushToken}  (N6), lalu A4 logout
```

Push dikirim bersamaan dengan email dan notifikasi in-app (inbox N1–N4), dengan
isi yang setara. **Inbox in-app tetap menjadi sumber kebenaran.** Push hanyalah
sinyal: bisa terlambat, tertunda oleh mode hemat baterai, atau tidak sampai.
Jangan menyimpan status pengajuan dari isi push; selalu ambil ulang dari API.

---

## 2. Prasyarat Firebase

| Item | Dev | Produksi |
|---|---|---|
| Proyek Firebase | `bhap-3aa54` | proyek terpisah (menyusul) |
| Android | daftarkan *package name* di Project settings → Your apps → Add app → Android, unduh `google-services.json` | sama, dengan proyek produksi |
| iOS | daftarkan *bundle ID* (Add app → iOS), unduh `GoogleService-Info.plist` | sama |
| Kunci APNs (iOS) | unggah kunci `.p8` dari Apple Developer di Project settings → Cloud Messaging | sama |

Hubungi tim backend untuk akses ke proyek Firebase. Aplikasi **wajib** memakai
proyek yang sama dengan backend. Token dari proyek lain ditolak FCM
(`SENDER_ID_MISMATCH`), dan push tidak akan pernah sampai.

Build dev memakai berkas konfigurasi proyek dev; build rilis memakai proyek
produksi. Dengan begitu push uji tidak pernah sampai ke HP nasabah sungguhan.

---

## 3. API yang dipanggil aplikasi

Base URL melalui gateway: `http://localhost:8080/api/v1` (dev). Semua request
membawa `Authorization: Bearer <accessToken>` dan hanya untuk peran **NASABAH**.

### N5 · Daftarkan perangkat: `POST /devices`

```http
POST /api/v1/devices
Authorization: Bearer <accessToken>
Content-Type: application/json

{ "pushToken": "<token FCM>", "platform": "android" }
```

| Field | Aturan |
|---|---|
| `pushToken` | wajib, 1–512 karakter, token FCM apa adanya |
| `platform` | wajib, `android` atau `ios` |

Respons `201`:

```json
{ "data": { "devicesId": 82, "platform": "android", "registeredAt": "2026-12-12T16:13:21.132Z" } }
```

**Kapan dipanggil:**

| Kejadian | Panggil N5? |
|---|---|
| Login berhasil | Ya |
| Aplikasi dibuka atau kembali ke foreground dan pengguna masih login | Ya (paling lambat sekali sehari) |
| Token FCM berganti (`onNewToken` / `onTokenRefresh`) dan pengguna masih login | Ya |
| Token berganti saat belum login | Tidak; simpan lalu kirim saat login |

Kenapa harus didaftarkan ulang secara berkala: backend **hanya mengirim push ke
token yang didaftarkan dalam 60 hari terakhir**, maksimal 10 perangkat terbaru
per nasabah. Token yang tidak didaftarkan ulang dianggap mati.

Memanggil N5 berulang kali dengan token yang sama aman: barisnya diperbarui,
bukan ditambah. Kalau HP yang sama dipakai login akun lain, token otomatis
pindah ke akun yang terakhir mendaftarkannya.

### N6 · Hapus perangkat saat logout: `DELETE /devices/{pushToken}`

```http
DELETE /api/v1/devices/<encodeURIComponent(token)>
Authorization: Bearer <accessToken>
```

- Respons selalu **`204`**, termasuk untuk token yang tidak ada atau milik
  pengguna lain. Dalam dua kasus itu tidak ada yang dihapus.
- **Encode token** sebagai segmen path (`encodeURIComponent` / `Uri.encode` /
  `addingPercentEncoding`). Token FCM memuat `:` dan bisa berubah format di masa depan.

**Urutan logout yang benar:**

1. `DELETE /devices/{pushToken}`. Ini butuh access token, jadi lakukan
   **sebelum** menghapus sesi. Kalau access token kedaluwarsa, refresh dulu (A3).
2. `POST /auth/logout` (A4).
3. Opsional: `FirebaseMessaging.deleteToken()`, supaya token lama tidak bisa
   dipakai lagi. Login berikutnya akan mendapat token baru.
4. Hapus sesi lokal.

Kalau N6 gagal (misalnya offline), lanjutkan logout saja. Token itu akan
pindah ke akun berikutnya yang login di HP ini, atau kedaluwarsa setelah 60 hari.

### Error yang mungkin muncul

| HTTP | Kode | Tindakan |
|---|---|---|
| 400 | `VALIDATION_FAILED` | token kosong/terlalu panjang atau `platform` salah; periksa body |
| 401 | `TOKEN_EXPIRED` | refresh (A3) sekali, lalu ulangi |
| 401 | `TOKEN_INVALID` / `TOKEN_MISSING` | arahkan ke login |
| 403 | `ROLE_FORBIDDEN` | akun bukan NASABAH; jangan daftarkan perangkat |
| 503 | `SERVICE_UNAVAILABLE` | coba lagi nanti; jangan memblokir pengguna |

Kegagalan N5 **tidak boleh** menghalangi pengguna memakai aplikasi. Cukup coba
lagi saat aplikasi dibuka berikutnya.

---

## 4. Push yang akan diterima

Dua jenis push: perubahan status pengajuan KPR (di bawah) dan pengumuman
(lihat akhir bagian ini).

```json
{
  "notification": {
    "title": "Selamat, Pengajuan Disetujui",
    "body": "Selamat! Pengajuan KPR KPR-2026-0002 disetujui. Petugas akan segera menghubungi kamu."
  },
  "data": {
    "type": "APPLICATION_STATUS",
    "applicationsId": "81",
    "applicationNumber": "KPR-2026-0002",
    "toStatus": "APPROVED"
  }
}
```

| Field `data` | Isi |
|---|---|
| `type` | `APPLICATION_STATUS`, atau `ANNOUNCEMENT` untuk pengumuman. Abaikan `type` lain yang belum dikenal (jenis baru bisa ditambah nanti). |
| `applicationsId` | id pengajuan untuk `GET /applications/{id}` (I3) |
| `applicationNumber` | nomor pengajuan untuk ditampilkan |
| `toStatus` | status baru, lihat tabel di bawah |

**Semua nilai `data` berupa string** (aturan FCM). Ubah `applicationsId` ke
angka sendiri. Isi push sengaja tidak memuat nama, nominal, atau data pribadi
lain, karena push tampil di layar kunci.

| `toStatus` | Judul | Isi |
|---|---|---|
| `SUBMITTED` | Pengajuan KPR Diterima | Pengajuan {no} sudah kami terima. Unggah dokumen agar segera diverifikasi. |
| `DOCUMENT_VERIFICATION` | Dokumen Sedang Diverifikasi | Dokumen pengajuan {no} sedang diverifikasi petugas. |
| `DOCUMENT_REVISION` | Perbaikan Dokumen Diperlukan | Pengajuan {no} perlu perbaikan dokumen paling lambat {tanggal}. |
| `UNDER_REVIEW` | Pengajuan Sedang Ditinjau | Dokumen pengajuan {no} lengkap dan sedang ditinjau petugas. |
| `APPROVED` | Selamat, Pengajuan Disetujui | Selamat! Pengajuan KPR {no} disetujui. Petugas akan segera menghubungi kamu. |
| `REJECTED` | Keputusan Pengajuan KPR | Pengajuan KPR {no} belum dapat disetujui. Buka aplikasi untuk informasi selengkapnya. |

`CREDIT_SCORING` tidak dikirimi push karena status itu langsung berlanjut ke
`UNDER_REVIEW`.

**Push pengumuman** (`data.type = "ANNOUNCEMENT"`) dikirim ke topik FCM
`announcements`, bukan ke token per HP. Aplikasi perlu `subscribeToTopic("announcements")`
sekali. Isi dan cara menanganinya: [PENGUMUMAN-FIRESTORE.md](PENGUMUMAN-FIRESTORE.md#7-push-notification-pengumuman) bagian 7.

Pengaturan per platform yang dikirim backend:

- **Android:** `priority: high`, suara default. Backend **tidak** mengisi
  `channel_id`, jadi aplikasi perlu menentukan channel default (lihat bagian 5).
- **iOS:** `aps.sound = "default"`.

---

## 5. Menangani push di aplikasi

| Kondisi aplikasi | Siapa yang menampilkan | Yang perlu dilakukan aplikasi |
|---|---|---|
| Background / tertutup | Sistem operasi, otomatis dari field `notification` | Tangani ketukan: buka detail pengajuan |
| Foreground (sedang dibuka) | **Tidak ada**, kecuali aplikasi menampilkannya sendiri | Tampilkan banner in-app atau notifikasi lokal, lalu segarkan data |

Setiap push `APPLICATION_STATUS` diterima, baik saat foreground maupun saat diketuk:

1. Segarkan jumlah belum dibaca (`GET /notifications/unread-count`, N4) dan,
   bila sedang tampil, daftar notifikasi (N1).
2. Kalau layar detail pengajuan yang sama sedang terbuka, muat ulang
   `GET /applications/{id}`.
3. Saat diketuk: buka layar detail pengajuan `applicationsId`. Kalau pengguna
   belum login atau sesinya habis, arahkan ke login dulu, lalu lanjutkan ke
   detail. Kalau API menjawab 404 (bukan milik akun yang sedang login),
   tampilkan daftar pengajuan.

### Android (Kotlin, FirebaseMessaging)

```kotlin
// AndroidManifest.xml
// <uses-permission android:name="android.permission.POST_NOTIFICATIONS"/>   (Android 13+)
// <meta-data android:name="com.google.firebase.messaging.default_notification_channel_id"
//            android:value="pengajuan_kpr"/>
// <service android:name=".push.BhapMessagingService" android:exported="false">
//     <intent-filter><action android:name="com.google.firebase.MESSAGING_EVENT"/></intent-filter>
// </service>

class BhapMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        // Simpan; kirim ke POST /devices bila pengguna sedang login.
        DeviceRegistrar.onTokenChanged(token, platform = "android")
    }

    override fun onMessageReceived(message: RemoteMessage) {
        // Dipanggil saat FOREGROUND (push dengan field notification).
        val data = message.data
        if (data["type"] != "APPLICATION_STATUS") return
        InAppBanner.show(message.notification?.title, message.notification?.body, data["applicationsId"])
        NotificationsRepository.refreshUnreadCount()
    }
}

// Saat aplikasi start: buat channel (sekali) dan minta izin di Android 13+.
NotificationManagerCompat.from(context).createNotificationChannel(
    NotificationChannelCompat.Builder("pengajuan_kpr", NotificationManagerCompat.IMPORTANCE_HIGH)
        .setName("Status pengajuan KPR").build()
)

// Ketukan saat background: data push ada di extras intent activity peluncur.
override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    intent.extras?.getString("applicationsId")?.toLongOrNull()?.let { openApplicationDetail(it) }
}
```

### iOS (Swift, FirebaseMessaging)

```swift
// Capabilities: Push Notifications + Background Modes → Remote notifications.
func application(_ app: UIApplication, didFinishLaunchingWithOptions opts: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    FirebaseApp.configure()
    Messaging.messaging().delegate = self
    UNUserNotificationCenter.current().delegate = self
    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) { _, _ in }
    app.registerForRemoteNotifications()
    return true
}

extension AppDelegate: MessagingDelegate {
    func messaging(_ messaging: Messaging, didReceiveRegistrationToken token: String?) {
        guard let token else { return }
        DeviceRegistrar.onTokenChanged(token, platform: "ios")   // POST /devices bila login
    }
}

extension AppDelegate: UNUserNotificationCenterDelegate {
    // Foreground: tetap tampilkan banner, lalu segarkan data.
    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification,
                                withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        NotificationsRepository.refreshUnreadCount()
        done([.banner, .sound])
    }
    // Diketuk.
    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse,
                                withCompletionHandler done: @escaping () -> Void) {
        let info = r.notification.request.content.userInfo
        if info["type"] as? String == "APPLICATION_STATUS",
           let id = (info["applicationsId"] as? String).flatMap(Int.init) {
            Router.openApplicationDetail(id)
        }
        done()
    }
}
```

### Flutter (`firebase_messaging`)

```dart
final fm = FirebaseMessaging.instance;
await fm.requestPermission();                       // iOS + Android 13+
await fm.setForegroundNotificationPresentationOptions(alert: true, sound: true); // iOS

Future<void> registerDevice() async {
  final token = await fm.getToken();
  if (token != null && session.isLoggedIn) {
    await api.post('/devices', {'pushToken': token, 'platform': Platform.isIOS ? 'ios' : 'android'});
  }
}
fm.onTokenRefresh.listen((_) => registerDevice());

FirebaseMessaging.onMessage.listen((m) {            // foreground
  if (m.data['type'] == 'APPLICATION_STATUS') {
    showInAppBanner(m.notification?.title, m.notification?.body, m.data['applicationsId']);
    notifications.refreshUnreadCount();
  }
});
FirebaseMessaging.onMessageOpenedApp.listen(openFromPush);        // diketuk saat background
final initial = await fm.getInitialMessage();                     // diketuk saat aplikasi tertutup
if (initial != null) openFromPush(initial);

void openFromPush(RemoteMessage m) {
  final id = int.tryParse(m.data['applicationsId'] ?? '');
  if (m.data['type'] == 'APPLICATION_STATUS' && id != null) router.openApplicationDetail(id);
}

Future<void> logout() async {
  final token = await fm.getToken();
  if (token != null) {
    await api.delete('/devices/${Uri.encodeComponent(token)}').catchError((_) {});
  }
  await api.post('/auth/logout');
  await fm.deleteToken();                           // opsional
  session.clear();
}
```

---

## 6. Cara menguji

| Yang diuji | Cara |
|---|---|
| Aplikasi bisa menerima push | Konsol Firebase → **Messaging → New campaign → Notifications → Send test message**, tempel token FCM dari log aplikasi |
| Token terdaftar di backend | Login sebagai nasabah, lalu cek N5 menjawab `201` (Network inspector / log) |
| Alur penuh | Login nasabah yang punya pengajuan. Minta petugas (akun STAFF/ADMIN di Postman) mengubah status pengajuan itu, misalnya verifikasi dokumen atau keputusan. Push muncul dalam beberapa detik. |
| Ketukan membuka detail | Kirim push saat aplikasi di background dan saat tertutup, lalu ketuk |
| Logout | Setelah logout, ubah lagi status pengajuan; HP itu tidak boleh menerima push |

Untuk alur penuh, tim backend bisa melihat hasil tiap pengiriman di tabel
`gry_notifications` (`channel = 'PUSH'`): `SENT`, atau `FAILED` beserta
alasannya, misalnya `UNREGISTERED` atau `INVALID_ARGUMENT`.

Akun uji dev (password `rahasia123`): nasabah `andi@example.com`, petugas
`staff1@example.com`, admin `admin@example.com`. Koleksi Postman:
`BHAP API v1 (Handoff).postman_collection.json` di root repo backend.

Tanpa HP pun backend bisa diuji lewat halaman uji browser di
`notification/tools/push-test` (lihat README notification-service).

---

## 7. Masalah yang sering terjadi

| Gejala | Penyebab yang mungkin |
|---|---|
| Tidak ada push sama sekali, `gry_notifications` berisi `FAILED … SENDER_ID_MISMATCH` | Berkas konfigurasi aplikasi dari proyek Firebase lain |
| `FAILED … UNREGISTERED` | Token lama; aplikasi dihapus/dipasang ulang dan token baru belum dikirim ke N5 |
| Tidak ada baris `PUSH` sama sekali untuk event itu | Token tidak terdaftar, sudah lebih dari 60 hari, atau sudah dihapus lewat N6 |
| Android: push sampai tetapi tidak tampil saat aplikasi dibuka | Normal: di foreground aplikasi harus menampilkannya sendiri (`onMessageReceived`) |
| Android 13+: tidak pernah tampil | Izin `POST_NOTIFICATIONS` belum diminta/ditolak |
| iOS: tidak pernah sampai | Kunci APNs belum diunggah ke Firebase atau capability Push Notifications belum aktif. Uji di perangkat fisik; dukungan push di simulator terbatas |
| Push tertunda beberapa menit | Mode hemat baterai / Doze; inbox in-app tetap benar saat aplikasi dibuka |

---

## 8. Daftar periksa sebelum rilis

- [ ] Berkas konfigurasi Firebase produksi dipakai di build rilis
- [ ] Izin notifikasi diminta pada saat yang wajar (bukan langsung di layar pertama)
- [ ] N5 dipanggil setelah login, saat aplikasi dibuka, dan saat token berganti
- [ ] N6 dipanggil saat logout, sebelum sesi dihapus
- [ ] Push di foreground ditampilkan sebagai banner in-app dan menyegarkan badge
- [ ] Ketukan push membuka detail pengajuan, termasuk dari kondisi aplikasi tertutup dan belum login
- [ ] `type` yang tidak dikenal diabaikan tanpa crash
- [ ] Token FCM tidak ditulis ke log produksi atau analytics
- [ ] Android: channel `pengajuan_kpr` dibuat dan dijadikan default
- [ ] iOS: kunci APNs produksi diunggah ke proyek Firebase produksi
