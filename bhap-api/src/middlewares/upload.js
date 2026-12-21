import multer from 'multer';

import { UPLOAD } from '../config/http.js';
import { detectMimeType } from './fileType.js';
import { findFileIssue } from './fileIntegrity.js';
import {
  FileContentInvalidError,
  UnsupportedFileTypeError,
  ValidationError,
} from '../errors/index.js';

/**
 * Penerimaan berkas unggahan.
 *
 * memoryStorage, bukan diskStorage: berkas sampai di handler sebagai Buffer,
 * lalu service yang memutuskan ke mana disimpan lewat FileStorage. Kalau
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
 * Memeriksa jenis berkas dan mengubahnya menjadi bentuk yang dipakai service.
 *
 * Jenis ditentukan dari isi berkas (lihat fileType.js), bukan dari mimetype
 * yang dilaporkan klien.
 *
 * @param {readonly string[]} allowedMimeTypes
 * @param {{ minImageSide?: number }} [options]
 */
function normalizeUploadedFile(allowedMimeTypes, { minImageSide } = {}) {
  function normalizeUploadedFileMiddleware(req, res, next) {
    if (!req.file) {
      return next(new ValidationError('Berkas belum dipilih.', [
        { field: 'file', issue: 'required' },
      ]));
    }

    const mimeType = detectMimeType(req.file.buffer);
    if (!allowedMimeTypes.includes(mimeType)) {
      return next(new UnsupportedFileTypeError(allowedMimeTypes));
    }

    const issue = findFileIssue(req.file.buffer, mimeType, { minImageSide });
    if (issue) {
      return next(new FileContentInvalidError(issue, issue === 'IMAGE_TOO_SMALL' ? { minImageSide } : undefined));
    }

    req.uploadedFile = {
      buffer: req.file.buffer,
      mimeType,
      // Ekstensi diturunkan dari jenis yang sudah lolos daftar putih di atas,
      // tidak pernah dari nama berkas kiriman pengguna. Nama asli bisa berisi
      // karakter path seperti ../ yang menulis berkas ke tempat lain di disk.
      extension: UPLOAD.extensionByMime[mimeType],
      size: req.file.size,
      // Nama asli HANYA untuk ditampilkan (J1 fileName). Tidak pernah dipakai
      // untuk path penyimpanan: yang tersisa hanya bagian setelah / atau       // terakhir, tanpa karakter kontrol.
      originalName: sanitizeFileName(req.file.originalname),
    };

    return next();
  }

  normalizeUploadedFileMiddleware.allowedMimeTypes = allowedMimeTypes;
  return normalizeUploadedFileMiddleware;
}

function sanitizeFileName(name) {
  if (!name) return null;
  // eslint-disable-next-line no-control-regex
  const base = String(name).split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f"]/g, '').trim();
  return base ? base.slice(0, 255) : null;
}

export { createUpload, normalizeUploadedFile, sanitizeFileName };
