import crypto from 'node:crypto';
import { Readable } from 'node:stream';

import { createClient } from '@supabase/supabase-js';

import FileStorage from './FileStorage.js';
import { NotFoundError } from '../../errors/index.js';

/**
 * Penyimpanan berkas di Supabase Storage, alternatif gratis untuk
 * LocalFileStorage (lihat README bagian "Penyimpanan berkas").
 *
 * Dipakai lewat service_role key, BUKAN anon key: endpoint di sini sudah
 * memeriksa kepemilikan dan peran sendiri sebelum memanggil fileStorage, jadi
 * yang dibutuhkan adalah akses penuh ke bucket dari sisi server, bukan Row
 * Level Security per pengguna Supabase (aplikasi ini tidak memakai Supabase
 * Auth). service_role key harus tetap rahasia -- jangan pernah dikirim ke
 * klien.
 *
 * Bucket harus dibuat PRIVATE di dashboard Supabase. Kunci yang disimpan di
 * storageKey (dan di kolom file_url) adalah path di dalam bucket, bukan URL
 * publik -- sama seperti LocalFileStorage, satu-satunya jalan keluar berkas
 * tetap endpoint ber-autentikasi di routes/.
 */
class SupabaseFileStorage extends FileStorage {
  #client;
  #bucket;

  constructor({ url, serviceRoleKey, bucket }) {
    super();
    this.#client = createClient(url, serviceRoleKey);
    this.#bucket = bucket;
  }

  /** Tidak ada yang perlu disiapkan -- bucket dibuat sekali di dashboard. */
  async init() {}

  async save(buffer, { prefix, extension }) {
    const safePrefix = String(prefix).replace(/[^a-zA-Z0-9_-]/g, '');
    const unique = crypto.randomBytes(8).toString('hex');
    const storageKey = `${safePrefix}-${Date.now()}-${unique}${extension}`;

    const { error } = await this.#client.storage
      .from(this.#bucket)
      .upload(storageKey, buffer, { contentType: 'application/octet-stream', upsert: false });

    if (error) {
      throw new Error(`Gagal mengunggah berkas ke Supabase Storage: ${error.message}`);
    }

    return { storageKey, size: buffer.length };
  }

  async readStream(storageKey) {
    const { data, error } = await this.#client.storage.from(this.#bucket).download(storageKey);
    if (error || !data) {
      // Baris database ada tapi berkasnya tidak ada di bucket -- padanan
      // kasus "hilang dari disk" di LocalFileStorage.
      throw new NotFoundError('Berkas tidak ditemukan di penyimpanan.');
    }
    // data adalah web Blob (fetch standard); dikonversi ke Node Readable
    // supaya controller yang sudah ada (res.pipe, streamToBuffer) tidak
    // perlu tahu bedanya dengan LocalFileStorage.
    return Readable.fromWeb(data.stream());
  }

  async remove(storageKey) {
    const { error } = await this.#client.storage.from(this.#bucket).remove([storageKey]);
    // Supabase tidak mengembalikan error kalau key tidak ada -- konsisten
    // dengan LocalFileStorage yang juga menelan ENOENT di sini.
    if (error) {
      throw new Error(`Gagal menghapus berkas di Supabase Storage: ${error.message}`);
    }
  }
}

export default SupabaseFileStorage;
