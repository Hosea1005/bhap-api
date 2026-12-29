import 'dotenv/config';

/**
 * Satu-satunya tempat process.env dibaca (pola yang sama dengan bhap-api).
 */

function required(source, name) {
  const value = source[name];
  if (value === undefined || value === '') {
    throw new Error(`Konfigurasi ${name} belum diisi. Salin .env.example menjadi .env lalu lengkapi.`);
  }
  return value;
}

function number(source, name, fallback) {
  const raw = source[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Konfigurasi ${name} harus berupa angka, bukan "${raw}".`);
  }
  return parsed;
}

function oneOf(source, name, allowed, fallback) {
  const raw = source[name];
  if (raw === undefined || raw === '') return fallback;
  if (!allowed.includes(raw)) {
    throw new Error(`Konfigurasi ${name} harus salah satu dari [${allowed.join(', ')}], bukan "${raw}".`);
  }
  return raw;
}

/** Membaca konfigurasi dari source (default process.env); dipisah supaya bisa diuji. */
function createEnv(source = process.env) {
  const isProduction = source.NODE_ENV === 'production';
  const emailProvider = oneOf(source, 'EMAIL_PROVIDER', ['smtp', 'log'], 'log');
  const pushProvider = oneOf(source, 'PUSH_PROVIDER', ['fcm', 'log'], 'log');

  return Object.freeze({
    nodeEnv: source.NODE_ENV || 'development',
    isProduction,

    health: Object.freeze({
      port: number(source, 'HEALTH_PORT', 3002),
      host: source.HEALTH_HOST || '127.0.0.1',
    }),

    database: Object.freeze({
      user: required(source, 'DB_USER'),
      password: required(source, 'DB_PASSWORD'),
      connectString: required(source, 'DB_CONNECT_STRING'),
      poolMin: number(source, 'DB_POOL_MIN', 1),
      poolMax: number(source, 'DB_POOL_MAX', 4),
    }),

    rabbitmq: Object.freeze({
      url: required(source, 'RABBITMQ_URL'),
      // Harus sama dengan RABBITMQ_EXCHANGE di bhap-api.
      exchange: source.RABBITMQ_EXCHANGE || 'bhap.events',
      prefetch: number(source, 'RABBITMQ_PREFETCH', 10),
      // Percobaan total per event (1 kiriman pertama + retry). Setelah habis,
      // event masuk DLQ dan baris notifikasinya berstatus FAILED.
      maxAttempts: number(source, 'NOTIFICATION_MAX_ATTEMPTS', 5),
      // Jeda antar-retry. Nilai ini menjadi argumen x-message-ttl queue retry;
      // mengubahnya setelah queue dibuat butuh menghapus queue retry dulu.
      retryDelayMs: number(source, 'NOTIFICATION_RETRY_DELAY_MS', 30_000),
    }),

    email: Object.freeze({
      // log  : tidak mengirim, hanya mencatat ke log (default, tanpa setup).
      // smtp : kirim lewat SMTP. Dev: Mailpit dari docker-compose (port 1025,
      //        kotak masuk di http://localhost:8025).
      provider: emailProvider,
      from: source.EMAIL_FROM || 'BHAP KPR <no-reply@bhap.local>',
      smtp:
        emailProvider === 'smtp'
          ? Object.freeze({
              host: required(source, 'SMTP_HOST'),
              port: number(source, 'SMTP_PORT', 587),
              secure: source.SMTP_SECURE === 'true',
              user: source.SMTP_USER || null,
              password: source.SMTP_PASSWORD || null,
            })
          : null,
    }),

    push: Object.freeze({
      // log : tidak mengirim, hanya mencatat judul + ujung token (default).
      // fcm : Firebase Cloud Messaging HTTP v1 (Android dan iOS).
      provider: pushProvider,
      // File JSON service account dari konsol Firebase (Project settings ->
      // Service accounts -> Generate new private key). RAHASIA: simpan di
      // secrets/ (diabaikan git), jangan di-commit.
      serviceAccountFile: pushProvider === 'fcm' ? required(source, 'FIREBASE_SERVICE_ACCOUNT_FILE') : null,
      // Topik FCM untuk pengumuman; aplikasi berlangganan topik yang sama.
      announcementTopic: source.FCM_ANNOUNCEMENT_TOPIC || 'announcements',
    }),

    // Tautan di email menuju aplikasi web.
    appBaseUrl: (source.APP_BASE_URL || 'http://localhost:5173').replace(/\/+$/, ''),

    log: Object.freeze({
      level: oneOf(source, 'LOG_LEVEL', ['fatal', 'error', 'warn', 'info', 'debug', 'trace'], isProduction ? 'info' : 'debug'),
      loki: source.LOKI_HOST
        ? Object.freeze({
            host: source.LOKI_HOST,
            username: required(source, 'LOKI_USERNAME'),
            password: required(source, 'LOKI_PASSWORD'),
          })
        : null,
    }),
  });
}

const env = createEnv();

export { createEnv };
export default env;
