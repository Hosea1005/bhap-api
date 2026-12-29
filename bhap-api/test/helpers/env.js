// Dimuat sebelum setiap file test (lihat --import di script "test" package.json),
// dan boleh juga di-import paling awal oleh test: config/env membaca process.env
// saat dimuat. dotenv tidak menimpa variabel yang sudah ada, jadi nilai di bawah
// menang atas .env lokal: test tidak pernah memakai kredensial atau layanan asli.
Object.assign(process.env, {
  NODE_ENV: 'test',
  // Bukan key sungguhan; cukup supaya config lolos. Tidak diverifikasi saat load.
  JWT_PUBLIC_KEY: '-----BEGIN PUBLIC KEY-----\ntest\n-----END PUBLIC KEY-----',
  JWT_PUBLIC_KEY_PATH: '',
  DB_USER: 'test',
  DB_PASSWORD: 'test',
  DB_CONNECT_STRING: 'test',
  // 32 byte nol -- hanya untuk test.
  FIELD_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
  LOG_LEVEL: 'fatal',
  // Layanan luar dimatikan: tanpa log ke Loki, panggilan Gemini, upload Supabase,
  // publish RabbitMQ, atau akses Firebase dari .env developer.
  LOKI_HOST: '',
  GEMINI_API_KEY: '',
  STORAGE_PROVIDER: 'local',
  RABBITMQ_URL: '',
  FIREBASE_SERVICE_ACCOUNT_FILE: '',
  FIREBASE_PROJECT_ID: '',
  EKYC_PROVIDER: '',
  SLIK_OJK_PROVIDER: '',
});
