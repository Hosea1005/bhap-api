// Harus di-import PALING AWAL oleh test yang memuat src/main: import ES Modules
// dijalankan sesuai urutannya, dan config/env membaca process.env saat dimuat.
// Hanya supaya config lolos; test yang memakainya tidak menyentuh database.
Object.assign(process.env, {
  // Bukan key sungguhan; cukup supaya config lolos. Tidak diverifikasi saat load.
  JWT_PUBLIC_KEY: '-----BEGIN PUBLIC KEY-----\ntest\n-----END PUBLIC KEY-----',
  DB_USER: 'test',
  DB_PASSWORD: 'test',
  DB_CONNECT_STRING: 'test',
  // 32 byte nol -- hanya untuk test.
  FIELD_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
});
