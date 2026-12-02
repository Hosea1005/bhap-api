'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const { FileStorage } = require('../../application/ports');
const { NotFoundError } = require('../../domain/errors');

/**
 * Penyimpanan berkas di disk mesin backend.
 *
 * Folder penyimpanan berada DI LUAR apa pun yang disajikan web server. Berkas
 * dokumen berisi KTP dan slip gaji; kalau foldernya dipasang dengan
 * express.static, siapa pun yang menebak URL bisa mengunduhnya tanpa login,
 * tanpa pemeriksaan peran, dan tanpa jejak. Satu-satunya jalan keluar berkas
 * adalah endpoint ber-autentikasi yang memeriksa kepemilikan lebih dulu.
 *
 * Nama berkas dibangkitkan server, tidak pernah memakai nama asli dari
 * pengguna. Nama asli bisa berisi karakter path seperti ../ yang menulis
 * berkas ke tempat lain di disk.
 */
class LocalFileStorage extends FileStorage {
  #root;

  constructor({ directory }) {
    super();
    this.#root = path.resolve(directory);
  }

  async init() {
    await fsp.mkdir(this.#root, { recursive: true });
  }

  /**
   * @param {Buffer} buffer
   * @param {{prefix: string, extension: string}} meta
   * @returns {Promise<{storageKey: string, size: number}>} storageKey = kunci internal, bukan URL
   */
  async save(buffer, { prefix, extension }) {
    await this.init();

    const safePrefix = String(prefix).replace(/[^a-zA-Z0-9_-]/g, '');
    const unique = crypto.randomBytes(8).toString('hex');
    const fileName = `${safePrefix}-${Date.now()}-${unique}${extension}`;

    const fullPath = path.join(this.#root, fileName);
    await fsp.writeFile(fullPath, buffer);

    return { storageKey: fileName, size: buffer.length };
  }

  async readStream(storageKey) {
    const fullPath = this.#resolve(storageKey);
    try {
      await fsp.access(fullPath, fs.constants.R_OK);
    } catch {
      // Baris database ada tapi berkasnya hilang dari disk. Terjadi kalau
      // database dipindah ke mesin lain tanpa membawa folder storage.
      throw new NotFoundError('Berkas tidak ditemukan di penyimpanan.');
    }
    return fs.createReadStream(fullPath);
  }

  async remove(storageKey) {
    try {
      await fsp.unlink(this.#resolve(storageKey));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  /**
   * Menolak kunci yang menunjuk ke luar folder penyimpanan.
   *
   * Kunci berasal dari kolom file_url di database, jadi seharusnya aman. Tapi
   * "seharusnya" bukan penjagaan: satu baris yang disisipkan lewat jalur lain
   * dengan isi '../../.env' cukup untuk membaca berkas apa pun yang bisa
   * dijangkau proses Node.
   */
  #resolve(storageKey) {
    const fullPath = path.resolve(this.#root, String(storageKey));
    const prefix = this.#root + path.sep;
    if (!fullPath.startsWith(prefix)) {
      throw new NotFoundError('Berkas tidak ditemukan.');
    }
    return fullPath;
  }
}

module.exports = LocalFileStorage;
