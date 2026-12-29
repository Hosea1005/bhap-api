import 'dotenv/config';
import fs from 'node:fs';

/**
 * Satu-satunya tempat process.env dibaca.
 *
 * Seluruh lapisan lain menerima nilai lewat parameter, bukan membaca env
 * sendiri. Itu yang membuat service dan logika bisnis bisa diuji tanpa
 * menyiapkan environment, dan membuat setiap konfigurasi yang dipakai aplikasi
 * terlihat di satu layar.
 */

/**
 * Membaca konfigurasi dari `source` (default process.env). Dipisah jadi fungsi
 * supaya setiap cabang validasi bisa diuji tanpa memuat ulang modul.
 */
function createEnv(source = process.env) {
  function required(name) {
    const value = source[name];
    if (value === undefined || value === '') {
      throw new Error(
        `Konfigurasi ${name} belum diisi. Salin .env.example menjadi .env lalu lengkapi.`
      );
    }
    return value;
  }

  function number(name, fallback) {
    const raw = source[name];
    if (raw === undefined || raw === '') return fallback;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      throw new Error(`Konfigurasi ${name} harus berupa angka, bukan "${raw}".`);
    }
    return parsed;
  }

  function list(name, fallback) {
    const raw = source[name];
    if (raw === undefined || raw === '') return fallback;
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }

  /** "true"/"false" (juga 1/0, yes/no); kosong = fallback. */
  function bool(name, fallback) {
    const raw = source[name];
    if (raw === undefined || raw === '') return fallback;
    const value = raw.trim().toLowerCase();
    if (['true', '1', 'yes'].includes(value)) return true;
    if (['false', '0', 'no'].includes(value)) return false;
    throw new Error(`Konfigurasi ${name} harus true atau false, bukan "${raw}".`);
  }

  /** FIREBASE_UID_PREFIX: huruf kecil, angka, dan '-'; maksimal 20 karakter. */
  function firebaseUidPrefix() {
    const raw = source.FIREBASE_UID_PREFIX;
    if (raw === undefined || raw === '') return null;
    if (!/^[a-z0-9-]{1,20}$/.test(raw)) {
      throw new Error(
        `Konfigurasi FIREBASE_UID_PREFIX hanya boleh huruf kecil, angka, dan '-' (maks. 20), bukan "${raw}".`
      );
    }
    return raw;
  }

  /** Nilai string terbatas pada daftar tertentu, dengan fallback kalau kosong. */
  function oneOf(name, allowed, fallback) {
    const raw = source[name];
    if (raw === undefined || raw === '') return fallback;
    if (!allowed.includes(raw)) {
      throw new Error(
        `Konfigurasi ${name} harus salah satu dari [${allowed.join(', ')}], bukan "${raw}".`
      );
    }
    return raw;
  }

  /**
   * Public key RS256 service auth (Java) untuk memverifikasi access token.
   * Dua cara mengisi, pilih salah satu:
   * - JWT_PUBLIC_KEY       : isi PEM langsung (cocok untuk container/secret manager)
   * - JWT_PUBLIC_KEY_PATH  : path ke berkas .pem (cocok untuk dev lokal)
   * Gagal start kalau keduanya kosong atau berkasnya tidak ada -- lebih baik
   * daripada start lalu menolak semua request dengan 401.
   */
  function readJwtPublicKey() {
    const inline = source.JWT_PUBLIC_KEY;
    // Di .env/secret satu baris, baris baru PEM ditulis sebagai "\n" literal.
    if (inline) return inline.replace(/\\n/g, '\n');

    const path = source.JWT_PUBLIC_KEY_PATH;
    if (!path) {
      throw new Error(
        'Konfigurasi JWT_PUBLIC_KEY atau JWT_PUBLIC_KEY_PATH belum diisi. ' +
          'Isi dengan public key service auth (auth/src/main/resources/keys/public.pem).'
      );
    }
    try {
      return fs.readFileSync(path, 'utf8');
    } catch (error) {
      throw new Error(`JWT_PUBLIC_KEY_PATH "${path}" tidak bisa dibaca: ${error.message}`);
    }
  }

  const isProduction = source.NODE_ENV === 'production';

  return Object.freeze({
    nodeEnv: source.NODE_ENV || 'development',
    isProduction,

    http: Object.freeze({
      port: number('PORT', 3000),
      host: source.HOST || '0.0.0.0',
      // Header Origin dari browser tidak pernah diakhiri "/"; "https://web.com/"
      // di env tetap harus cocok (auth/Spring juga membuangnya).
      corsOrigins: list('CORS_ORIGINS', ['http://localhost:5173']).map((origin) =>
        origin.replace(/\/+$/, '')
      ),
    }),

    database: Object.freeze({
      user: required('DB_USER'),
      password: required('DB_PASSWORD'),
      connectString: required('DB_CONNECT_STRING'),
      poolMin: number('DB_POOL_MIN', 2),
      poolMax: number('DB_POOL_MAX', 10),
      poolIncrement: number('DB_POOL_INCREMENT', 1),
      poolTimeout: number('DB_POOL_TIMEOUT', 60),
    }),

    // Token diterbitkan service auth (Java). issuer & audience harus sama
    // dengan app.jwt.issuer / app.jwt.audience di application.yaml service auth.
    jwt: Object.freeze({
      publicKey: readJwtPublicKey(),
      issuer: source.JWT_ISSUER || 'bhap-auth',
      audience: source.JWT_AUDIENCE || 'bhap-business',
    }),

    // Kunci enkripsi kolom data nasabah (src/database/FieldCipher.js). HARUS
    // sama dengan app.field-encryption-key di service auth: kolom phone
    // ditulis auth dan dibaca bhap-api. Kunci hilang = data terenkripsi hilang.
    security: Object.freeze({
      fieldEncryptionKey: required('FIELD_ENCRYPTION_KEY'),
    }),

    storage: Object.freeze({
      // 'local' (default, tanpa setup apa pun) atau 'supabase'. Lihat
      // src/container.js dan README bagian "Penyimpanan berkas".
      provider: source.STORAGE_PROVIDER || 'local',
      directory: source.STORAGE_DIR || './storage',
      maxUploadBytes: number('MAX_UPLOAD_BYTES', 5 * 1024 * 1024),
      // required() di sini sengaja baru dievaluasi kalau provider memang
      // 'supabase' -- pilih local (default) dan ketiganya tidak pernah dibaca,
      // jadi tidak memaksa siapa pun mengisi kredensial Supabase.
      supabase:
        source.STORAGE_PROVIDER === 'supabase'
          ? Object.freeze({
              url: required('SUPABASE_URL'),
              serviceRoleKey: required('SUPABASE_SERVICE_ROLE_KEY'),
              bucket: source.SUPABASE_STORAGE_BUCKET || 'documents',
            })
          : null,
    }),

    business: Object.freeze({
      dsrLimitPercent: number('DSR_LIMIT_PERCENT', 35),
      scoringRuleVersion: source.SCORING_RULE_VERSION || 'v1.0',
      applicationNumberPrefix: source.APPLICATION_NUMBER_PREFIX || 'KPR',
      // B1: true = POST /applications wajib membawa confirmationId wondr yang APPROVED.
      // Default false supaya klien lama dan demo tetap jalan; confirmationId yang
      // dikirim tetap selalu diperiksa.
      requireApplicationConfirmation: bool('REQUIRE_APPLICATION_CONFIRMATION', false),
    }),

    // Opsional dengan sengaja: aplikasi harus tetap boot dan semua fitur lain
    // tetap jalan tanpa ini diisi. Lihat src/container.js -- asisten
    // dokumen AI dimuat secara dinamis hanya kalau geminiApiKey terisi.
    // Gemini dipilih karena API-nya punya tier gratis (Google AI Studio),
    // lihat README bagian "Asisten dokumen AI".
    ai: Object.freeze({
      geminiApiKey: source.GEMINI_API_KEY || null,
      model: source.AI_MODEL || 'gemini-3.5-flash-lite',
      // J1: tolak unggahan yang isinya jelas bukan jenis dokumen yang dipilih.
      // Hanya berlaku bila geminiApiKey terisi.
      checkUploadContent: bool('DOCUMENT_CONTENT_CHECK', true),
    }),

    // Opsional dengan sengaja, sama seperti `ai` di atas: aplikasi tetap boot
    // dan verifikasi dokumen manual tetap jalan tanpa ini diisi. Lihat README
    // bagian "Verifikasi identitas (Dukcapil)" untuk kenapa ini perlu vendor
    // e-KYC berlisensi (Verihubs/Privy/VIDA/dll), bukan sekadar API key resmi
    // dari Dukcapil sendiri.
    //
    // provider='mock' memakai MockIdentityVerificationService (lihat
    // src/integrations/identity/) -- jawaban dummy dengan delay ~3 detik,
    // tanpa baseUrl/apiKey, berguna untuk demo/testing sebelum vendor asli
    // dipasang. mockScenario memilih dummy mana yang dibalas; lihat README.
    ekyc: Object.freeze({
      provider: source.EKYC_PROVIDER || null,
      baseUrl: source.EKYC_BASE_URL || null,
      apiKey: source.EKYC_API_KEY || null,
      timeoutMs: number('EXTERNAL_API_TIMEOUT_MS', 10_000),
      mockScenario: oneOf(
        'EKYC_MOCK_SCENARIO',
        ['match', 'mismatch', 'not_found'],
        'match'
      ),
    }),

    // Opsional dengan sengaja, sama seperti `ai` dan `ekyc` di atas. Lihat
    // README bagian "Cek riwayat kredit (SLIK/biro kredit)" -- akses SLIK OJK
    // langsung mensyaratkan status Pelapor (LJK terdaftar OJK), jadi di sini
    // diasumsikan providernya adalah biro kredit berlisensi (mis. Pefindo) atau
    // agregator yang sudah jadi Pelapor. Nama env var dipilih SLIK_OJK_* karena
    // itu yang dituju secara produk, walau provider sebenarnya yang dipasang
    // bisa jadi Pefindo/agregator -- bukan akses API resmi SLIK OJK langsung.
    //
    // provider='mock' memakai MockCreditBureauService (lihat
    // src/integrations/creditbureau/) -- jawaban dummy dengan delay ~3 detik,
    // tanpa baseUrl/apiKey. mockScenario memilih dummy mana yang dibalas;
    // lihat README.
    slikOjk: Object.freeze({
      provider: source.SLIK_OJK_PROVIDER || null,
      baseUrl: source.SLIK_OJK_BASE_URL || null,
      apiKey: source.SLIK_OJK_API_KEY || null,
      timeoutMs: number('EXTERNAL_API_TIMEOUT_MS', 10_000),
      mockScenario: oneOf(
        'SLIK_OJK_MOCK_SCENARIO',
        ['clean', 'bad_debt'],
        'clean'
      ),
    }),

    // Cloud Firestore untuk pengumuman (/announcements). Opsional dengan
    // sengaja: tanpa FIREBASE_SERVICE_ACCOUNT_FILE aplikasi tetap boot, hanya
    // endpoint pengumuman yang menjawab 503. Service account yang sama dengan
    // notification-service (proyek Firebase yang sama). RAHASIA: jangan di-commit.
    firebase: Object.freeze({
      serviceAccountFile: source.FIREBASE_SERVICE_ACCOUNT_FILE || null,
      // Kosong = project_id dari service account.
      projectId: source.FIREBASE_PROJECT_ID || null,
      firestoreDatabaseId: source.FIRESTORE_DATABASE_ID || '(default)',
      // Awalan UID Firebase untuk sinkron favorit (POST /firebase/token), mis.
      // "local", "staging", "prod". Wajib beda per lingkungan karena semua
      // lingkungan memakai proyek Firebase yang sama: tanpa awalan, nasabah id 7
      // di laptop dan di server berbagi favorit. Kosong = endpoint menjawab 503.
      uidPrefix: firebaseUidPrefix(),
    }),

    // RabbitMQ untuk event ke service lain (saat ini notification-service).
    // Opsional dengan sengaja: tanpa RABBITMQ_URL, bhap-api tetap jalan normal
    // dan event tetap dicatat di gry_outbox_events -- hanya belum dikirim.
    // Begitu RABBITMQ_URL diisi dan bhap-api di-restart, antrean itu terkirim.
    messaging: Object.freeze({
      rabbitmqUrl: source.RABBITMQ_URL || null,
      exchange: source.RABBITMQ_EXCHANGE || 'bhap.events',
      relayIntervalMs: number('OUTBOX_RELAY_INTERVAL_MS', 2000),
    }),

    // Level default: 'debug' di development (semua log kelihatan saat ngoding),
    // 'info' di production (debug/trace terlalu berisik & bisa menurunkan
    // throughput). Override eksplisit lewat LOG_LEVEL kalau perlu.
    log: Object.freeze({
      level: oneOf(
        'LOG_LEVEL',
        ['fatal', 'error', 'warn', 'info', 'debug', 'trace'],
        isProduction ? 'info' : 'debug'
      ),

      // Opsional dengan sengaja, sama seperti `ai`/`ekyc`/`slikOjk` di atas:
      // tanpa LOKI_HOST, aplikasi tetap boot normal dan log hanya tertulis ke
      // stdout (console di development, JSON di production). Isi ketiganya
      // untuk mulai mengirim log ke Grafana Cloud Loki -- lihat README bagian
      // "Logging" / .env.example untuk cara mendapatkan nilainya dari Grafana
      // Cloud Portal (Connections > Loki > Details).
      loki:
        source.LOKI_HOST
          ? Object.freeze({
              host: source.LOKI_HOST,
              username: required('LOKI_USERNAME'),
              password: required('LOKI_PASSWORD'),
            })
          : null,
    }),
  });
}

const env = createEnv();

export { createEnv };
export default env;
