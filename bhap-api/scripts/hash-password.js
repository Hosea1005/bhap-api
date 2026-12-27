#!/usr/bin/env node
import 'dotenv/config';
import bcrypt from 'bcryptjs';

import FieldCipher from '../src/database/FieldCipher.js';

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

// Email di gry_app_users terenkripsi setelah auth start (PiiBackfill), jadi
// baris dicari lewat email_hash juga. Sebelum itu, kolom email masih plaintext.
const cipher = process.env.FIELD_ENCRYPTION_KEY ? new FieldCipher(process.env.FIELD_ENCRYPTION_KEY) : null;

/** Klausa WHERE yang cocok untuk email plaintext maupun terenkripsi. */
function whereEmail(emails) {
  const plain = emails.map((e) => `'${e}'`).join(', ');
  if (!cipher) return ` WHERE email IN (${plain})`;
  const hashes = emails.map((e) => `'${cipher.blindIndex(e.trim().toLowerCase())}'`).join(',\n    ');
  return ` WHERE email IN (${plain})\n    OR email_hash IN (${hashes})`;
}

const SEED_ACCOUNTS = [
  'admin@example.com',
  'staff1@example.com',
  'staff2@example.com',
  'approver1@example.com',
  'adk1@example.com',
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
    console.log('Jalankan di SQL Developer:\n');
    console.log(`UPDATE gry_app_users`);
    console.log(`   SET password_hash = '${hash}'`);
    console.log(`${whereEmail(SEED_ACCOUNTS)};`);
    console.log('COMMIT;\n');
    console.log('Setelah itu ketiga akun seed bisa login dengan password yang sama.');
    console.log('Hanya untuk development -- jangan dipakai di mana pun selain laptop sendiri.\n');
    return;
  }

  const email = target ?? 'andi@example.com';
  console.log('Jalankan di SQL Developer:\n');
  console.log(`UPDATE gry_app_users`);
  console.log(`   SET password_hash = '${hash}'`);
  console.log(`${whereEmail([email])};`);
  console.log('COMMIT;\n');
}

main().catch((error) => {
  console.error('Gagal membangkitkan hash:', error.message);
  process.exit(1);
});
