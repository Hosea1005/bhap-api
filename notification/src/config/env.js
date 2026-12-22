import 'dotenv/config';

/**
 * Satu-satunya tempat process.env dibaca (pola yang sama dengan bhap-api).
 */

function required(name) {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`Konfigurasi ${name} belum diisi. Salin .env.example menjadi .env lalu lengkapi.`);
  }
  return value;
}

function number(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Konfigurasi ${name} harus berupa angka, bukan "${raw}".`);
  }
  return parsed;
}

function oneOf(name, allowed, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!allowed.includes(raw)) {
    throw new Error(`Konfigurasi ${name} harus salah satu dari [${allowed.join(', ')}], bukan "${raw}".`);
  }
  return raw;
}

const isProduction = process.env.NODE_ENV === 'production';
const emailProvider = oneOf('EMAIL_PROVIDER', ['smtp', 'log'], 'log');
const pushProvider = oneOf('PUSH_PROVIDER', ['fcm', 'log'], 'log');

const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction,

  health: Object.freeze({
    port: number('HEALTH_PORT', 3002),
    host: process.env.HEALTH_HOST || '127.0.0.1',
  }),

  database: Object.freeze({
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    connectString: required('DB_CONNECT_STRING'),
    poolMin: number('DB_POOL_MIN', 1),
    poolMax: number('DB_POOL_MAX', 4),
  }),

  rabbitmq: Object.freeze({
    url: required('RABBITMQ_URL'),
    // Harus sama dengan RABBITMQ_EXCHANGE di bhap-api.
    exchange: process.env.RABBITMQ_EXCHANGE || 'bhap.events',
    prefetch: number('RABBITMQ_PREFETCH', 10),
    // Percobaan total per event (1 kiriman pertama + retry). Setelah habis,
    // event masuk DLQ dan baris notifikasinya berstatus FAILED.
    maxAttempts: number('NOTIFICATION_MAX_ATTEMPTS', 5),
    // Jeda antar-retry. Nilai ini menjadi argumen x-message-ttl queue retry;
    // mengubahnya setelah queue dibuat butuh menghapus queue retry dulu.
    retryDelayMs: number('NOTIFICATION_RETRY_DELAY_MS', 30_000),
  }),

  email: Object.freeze({
    // log  : tidak mengirim, hanya mencatat ke log (default, tanpa setup).
    // smtp : kirim lewat SMTP. Dev: Mailpit dari docker-compose (port 1025,
    //        kotak masuk di http://localhost:8025).
    provider: emailProvider,
    from: process.env.EMAIL_FROM || 'BHAP KPR <no-reply@bhap.local>',
    smtp:
      emailProvider === 'smtp'
        ? Object.freeze({
            host: required('SMTP_HOST'),
            port: number('SMTP_PORT', 587),
            secure: process.env.SMTP_SECURE === 'true',
            user: process.env.SMTP_USER || null,
            password: process.env.SMTP_PASSWORD || null,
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
    serviceAccountFile: pushProvider === 'fcm' ? required('FIREBASE_SERVICE_ACCOUNT_FILE') : null,
    // Topik FCM untuk pengumuman; aplikasi berlangganan topik yang sama.
    announcementTopic: process.env.FCM_ANNOUNCEMENT_TOPIC || 'announcements',
  }),

  // Tautan di email menuju aplikasi web.
  appBaseUrl: (process.env.APP_BASE_URL || 'http://localhost:5173').replace(/\/+$/, ''),

  log: Object.freeze({
    level: oneOf('LOG_LEVEL', ['fatal', 'error', 'warn', 'info', 'debug', 'trace'], isProduction ? 'info' : 'debug'),
    loki: process.env.LOKI_HOST
      ? Object.freeze({
          host: process.env.LOKI_HOST,
          username: required('LOKI_USERNAME'),
          password: required('LOKI_PASSWORD'),
        })
      : null,
  }),
});

export default env;
