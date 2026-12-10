import { APPLICATION_STATUS as S, NOTIFICATION_TYPE as N } from '../constants.js';

/**
 * Teks notifikasi in-app (N1) per status tujuan, mengikuti COPY frontend
 * (shared/copy.id.ts:104-110) supaya sama di semua kanal.
 *
 * {no} diganti nomor pengajuan dan {tgl} diganti tenggat perbaikan oleh
 * database saat baris dibuat (statusHistoryRepository), karena keduanya baru
 * pasti di dalam transaksi perpindahan status.
 */
const INBOX_COPY = Object.freeze({
  [S.SUBMITTED]: {
    type: N.APPLICATION_SUBMITTED,
    title: 'BHAP · Pengajuan terkirim',
    body: 'Pengajuan {no} sudah kami terima. Unggah dokumen agar bisa segera diverifikasi.',
  },
  [S.DOCUMENT_VERIFICATION]: {
    type: N.DOCUMENT_VERIFICATION,
    title: 'BHAP · Dokumen sedang diverifikasi',
    body: 'Dokumen untuk {no} sedang diperiksa petugas.',
  },
  [S.DOCUMENT_REVISION]: {
    type: N.REVISION_REQUESTED,
    title: 'BHAP · Perlu perbaikan dokumen',
    body: 'Petugas meminta perbaikan dokumen untuk {no}. Kirim perbaikan paling lambat {tgl}.',
  },
  [S.CREDIT_SCORING]: {
    type: N.CREDIT_SCORING,
    title: 'BHAP · Penilaian kredit',
    body: 'Dokumen {no} sudah lengkap. Pengajuan sedang dinilai.',
  },
  [S.UNDER_REVIEW]: {
    type: N.UNDER_REVIEW,
    title: 'BHAP · Ditinjau petugas',
    body: 'Pengajuan {no} sedang ditinjau petugas.',
  },
  [S.APPROVED]: {
    type: N.APPROVED,
    title: 'BHAP · Persetujuan awal',
    body: 'Selamat! Pengajuan {no} mendapat persetujuan awal. Petugas akan menghubungimu.',
  },
  [S.REJECTED]: {
    type: N.REJECTED,
    title: 'BHAP · Pengajuan belum disetujui',
    body: 'Pengajuan {no} belum dapat disetujui. Lihat saran di detail pengajuan.',
  },
});

function inboxCopyFor(toStatus) {
  return INBOX_COPY[toStatus] ?? null;
}

export { INBOX_COPY, inboxCopyFor };
