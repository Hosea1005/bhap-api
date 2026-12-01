#!/usr/bin/env node
'use strict';

const bcrypt = require('bcryptjs');

/**
 * Membangkitkan hash bcrypt dan perintah UPDATE untuk memasangnya.
 *
 * Kenapa ini perlu: seluruh akun di 02-seed.sql memakai
 * 'HASH-SIMULASI-BUKAN-PASSWORD' sebagai password_hash. Itu memang bukan hash
 * bcrypt, hanya penanda bahwa kolomnya terisi. Akibatnya tidak satu pun akun
 * seed bisa login lewat API -- termasuk admin@example.com dan kedua akun
 * STAFF. Tanpa STAFF, verifikasi dokumen, scoring, dan keputusan
 * tidak bisa dicoba sama sekali.
 *
 * Seed sengaja tidak diubah: hash bcrypt berbeda setiap kali dibangkitkan,
 * jadi menuliskannya di berkas SQL membuat 02-seed.sql tidak lagi menghasilkan
 * data yang sama setiap kali dijalankan.
 *
 * Pakai:
 *   node scripts/hash-password.js rahasia123
 *   node scripts/hash-password.js rahasia123 staff1@example.com
 *   node scripts/hash-password.js rahasia123 --all
 */

const COST = 10;

const SEED_ACCOUNTS = [
  'admin@example.com',
  'staff1@example.com',
  'staff2@example.com',
  'andi@example.com',
  'siti@example.com',
  'budi@example.com',
  'dewi@example.com',
  'rizky@example.com',
  'fitri@example.com',
  'galih@example.com',
];

async function main() {
  const [plain, target] = process.argv.slice(2);

  if (!plain) {
    console.error('Pakai: node scripts/hash-password.js <password> [email|--all]');
    process.exit(1);
  }
  if (plain.length < 8) {
    console.error('Password minimal 8 karakter, sama dengan aturan di API.');
    process.exit(1);
  }

  const hash = await bcrypt.hash(plain, COST);

  console.log('\nHash bcrypt (cost %d):\n  %s\n', COST, hash);

  if (target === '--all') {
    const list = SEED_ACCOUNTS.map((e) => `'${e}'`).join(', ');
    console.log('Jalankan di SQL Developer:\n');
    console.log(`UPDATE gry_app_users`);
    console.log(`   SET password_hash = '${hash}'`);
    console.log(` WHERE email IN (${list});`);
    console.log('COMMIT;\n');
    console.log('Setelah itu ketiga akun seed bisa login dengan password yang sama.');
    console.log('Hanya untuk development -- jangan dipakai di mana pun selain laptop sendiri.\n');
    return;
  }

  const email = target ?? 'andi@example.com';
  console.log('Jalankan di SQL Developer:\n');
  console.log(`UPDATE gry_app_users`);
  console.log(`   SET password_hash = '${hash}'`);
  console.log(` WHERE email = '${email}';`);
  console.log('COMMIT;\n');
}

main().catch((error) => {
  console.error('Gagal membangkitkan hash:', error.message);
  process.exit(1);
});
