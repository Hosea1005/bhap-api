/**
 * Diimpor PALING ATAS di test yang memuat src/config/env.js (lewat logger,
 * server, atau connection). Nilai di sini menang atas .env lokal karena
 * dotenv tidak menimpa variabel yang sudah ada, jadi test tidak pernah
 * memakai kredensial asli, mengirim log ke Loki, atau push ke FCM.
 */
const defaults = {
  NODE_ENV: 'test',
  DB_USER: 'test_user',
  DB_PASSWORD: 'test_password',
  DB_CONNECT_STRING: 'localhost:1521/TEST',
  RABBITMQ_URL: 'amqp://guest:guest@127.0.0.1:5672',
  EMAIL_PROVIDER: 'log',
  PUSH_PROVIDER: 'log',
  LOG_LEVEL: 'fatal',
  LOKI_HOST: '',
  HEALTH_PORT: '0',
};

for (const [key, value] of Object.entries(defaults)) process.env[key] = value;
