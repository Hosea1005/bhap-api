import { PAGINATION } from '../config/http.js';

/**
 * Bentuk response. Sukses dibungkus `data`, gagal dibungkus `error`.
 *
 * Satu bentuk untuk seluruh endpoint supaya klien bisa menulis satu
 * interceptor dan selesai, bukan menebak bentuk per endpoint.
 */

function ok(res, data, status = 200) {
  return res.status(status).json({ data });
}

function created(res, data) {
  return ok(res, data, 201);
}

/** 204 tanpa body (hapus, tandai dibaca, logout). */
function noContent(res) {
  return res.status(204).end();
}

/** Daftar pendek tanpa meta paginasi (cabang, lokasi, rekap). */
function list(res, items) {
  return res.status(200).json({ data: items });
}

/**
 * `meta` selalu ada pada daftar, termasuk ketika hasilnya kosong. Klien yang
 * membaca `meta.totalPages` tidak perlu memeriksa keberadaannya lebih dulu.
 */
function paginated(res, { items, total }, page) {
  return res.status(200).json({
    data: items,
    meta: {
      page: page.page,
      pageSize: page.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / page.pageSize)),
    },
  });
}

/**
 * `traceId` (dari requestLogger.js, sama dengan header x-trace-id) ikut di
 * body supaya klien bisa menampilkannya ("Kode error: ...") dan tim bisa
 * langsung mencarinya di Grafana: {app="bhap-api"} |= "<traceId>".
 */
function fail(res, status, code, message, details) {
  const error = { code, message };
  if (details !== undefined) error.details = details;
  const traceId = res.req?.id;
  if (traceId !== undefined) error.traceId = traceId;
  return res.status(status).json({ error });
}

/**
 * Membaca page dan pageSize dari query.
 *
 * pageSize di atas batas dipotong, tidak ditolak: permintaan 1000 baris
 * hampir selalu salah ketik atau klien lama, dan menolaknya hanya memindahkan
 * masalah ke sisi klien tanpa alasan.
 */
function readPagination(query) {
  const page = Math.max(1, toInt(query.page, PAGINATION.defaultPage));
  const pageSize = Math.min(
    PAGINATION.maxPageSize,
    Math.max(1, toInt(query.pageSize, PAGINATION.defaultPageSize))
  );
  return { page, pageSize };
}

function toInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export { ok, created, noContent, list, paginated, fail, readPagination };
