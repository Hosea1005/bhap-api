// Harus di-import PALING AWAL oleh test yang memuat src/main: import ES Modules
// dijalankan sesuai urutannya, dan config/env membaca process.env saat dimuat.
// Hanya supaya config lolos; test yang memakainya tidak menyentuh database.
Object.assign(process.env, {
  JWT_SECRET: 'x'.repeat(40),
  DB_USER: 'test',
  DB_PASSWORD: 'test',
  DB_CONNECT_STRING: 'test',
});
