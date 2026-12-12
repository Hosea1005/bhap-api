# secrets/

Tempat file rahasia notification-service. Semua isi folder ini diabaikan git
(kecuali README ini) dan tidak ikut masuk image Docker; docker-compose
memasangnya read-only ke `/app/secrets`.

| File | Untuk |
| --- | --- |
| `firebase-service-account.json` | `PUSH_PROVIDER=fcm`. Dari konsol Firebase: Project settings -> Service accounts -> Generate new private key |

Lalu di `.env`:

```
PUSH_PROVIDER=fcm
FIREBASE_SERVICE_ACCOUNT_FILE=secrets/firebase-service-account.json
```

Jangan menempel isi file ini ke chat, email, atau repo. Kalau bocor: hapus key
tersebut di halaman Service accounts yang sama, lalu buat key baru.
