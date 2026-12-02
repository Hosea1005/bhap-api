'use strict';

const bcrypt = require('bcryptjs');

const { PasswordHasher } = require('../../application/ports');

/**
 * Hashing password dengan bcrypt.
 *
 * Dipakai bcryptjs, bukan bcrypt. Keduanya menghasilkan dan memverifikasi hash
 * yang sama, tapi bcrypt adalah modul native yang perlu node-gyp dan toolchain
 * C++ -- langkah yang paling sering gagal di laptop Windows anggota tim.
 * bcryptjs murni JavaScript dan `npm install` selalu berhasil.
 *
 * Cost 10 adalah titik tengah yang lazim: cukup lambat untuk menyulitkan
 * penebakan, cukup cepat untuk tidak terasa saat login.
 */
const COST = 10;

// Hash bcrypt valid (cost sama dengan COST) dari string acak yang tidak
// disimpan. Harus tepat 60 karakter: bcryptjs langsung membalas false untuk
// panjang lain tanpa menghitung apa pun, sehingga selisih waktunya terlihat.
// Kalau COST diubah, hash ini harus dibangkitkan ulang.
const DUMMY_HASH = '$2a$10$ZTtHXYbKgFWwCHXwq.aL/.qNn9E6Kk0mIiSX1gvDr9BSPDAmtGlye';

class BcryptPasswordHasher extends PasswordHasher {
  async hash(plain) {
    return bcrypt.hash(plain, COST);
  }

  async compare(plain, hash) {
    if (!hash) {
      // Pengguna tidak ditemukan. Tetap jalankan satu perbandingan palsu
      // supaya waktu respons login sama saja dengan kasus password salah;
      // selisih waktu yang konsisten bisa dipakai menguji email mana yang
      // terdaftar.
      await bcrypt.compare(plain, DUMMY_HASH);
      return false;
    }
    return bcrypt.compare(plain, hash);
  }
}

module.exports = BcryptPasswordHasher;
