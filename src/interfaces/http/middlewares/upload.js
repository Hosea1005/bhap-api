'use strict';

const multer = require('multer');

const { UPLOAD } = require('../../../domain/constants');
const { UnsupportedFileTypeError, ValidationError } = require('../../../domain/errors');

/**
 * Penerimaan berkas unggahan.
 *
 * memoryStorage, bukan diskStorage: berkas sampai di handler sebagai Buffer,
 * lalu use case yang memutuskan ke mana disimpan lewat port FileStorage. Kalau
 * multer menulis langsung ke disk, lapisan HTTP ikut menentukan tata letak
 * penyimpanan, dan mengganti penyimpanan nanti berarti menyentuh route.
 *
 * Batas ukuran dipasang di multer supaya berkas besar diputus saat diterima,
 * bukan setelah 50 MB terlanjur masuk memori.
 */
function createUpload({ maxUploadBytes }) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxUploadBytes, files: 1 },
  });
}

/**
 * Memeriksa jenis berkas dan mengubahnya menjadi bentuk yang dipakai use case.
 *
 * Jenis ditentukan dari mimetype yang dilaporkan multer. Catatan jujur tentang
 * batasnya: mimetype itu berasal dari klien dan bisa berbohong. Pemeriksaan
 * yang benar-benar aman membaca magic bytes di awal berkas. Untuk MVP ini
 * pemeriksaan mimetype dianggap cukup karena berkas tidak pernah dieksekusi
 * dan tidak pernah disajikan sebagai HTML, tapi jangan dianggap sebagai
 * jaminan.
 */
function normalizeUploadedFile(req, res, next) {
  if (!req.file) {
    return next(new ValidationError('Berkas belum dipilih.', [
      { field: 'file', issue: 'required' },
    ]));
  }

  const mimeType = req.file.mimetype;
  if (!UPLOAD.allowedMimeTypes.includes(mimeType)) {
    return next(new UnsupportedFileTypeError(UPLOAD.allowedMimeTypes));
  }

  req.uploadedFile = {
    buffer: req.file.buffer,
    mimeType,
    // Ekstensi diturunkan dari mimetype yang sudah lolos daftar putih di atas,
    // tidak pernah dari nama berkas kiriman pengguna. Nama asli bisa berisi
    // karakter path seperti ../ yang menulis berkas ke tempat lain di disk.
    extension: UPLOAD.extensionByMime[mimeType],
    size: req.file.size,
  };

  return next();
}

module.exports = { createUpload, normalizeUploadedFile };
