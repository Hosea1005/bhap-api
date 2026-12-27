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
    title: 'BHAP · Disetujui',
    body: '{no} disetujui. Cabang akan mengabarimu jadwal akad kredit.',
  },
  [S.AKAD_SCHEDULED]: {
    type: N.AKAD_SCHEDULED,
    title: 'BHAP · Akad dijadwalkan',
    body: 'Akad kredit {no} dijadwalkan {waktu} di {cabang}. Buka detail untuk membaca catatan petugas dan SPK.',
  },
  [S.COMPLETED]: {
    type: N.COMPLETED,
    title: 'BHAP · Akad selesai',
    body: 'Akad kredit {no} sudah selesai. Selamat atas rumah barumu!',
  },
  [S.REJECTED]: {
    type: N.REJECTED,
    title: 'BHAP · Pengajuan belum disetujui',
    body: 'Pengajuan {no} belum dapat disetujui. Lihat saran di detail pengajuan.',
  },
});

// Jadwal akad diubah (R2 RESCHEDULE): status tidak berubah, jadi bukan kunci status.
const RESCHEDULED_COPY = Object.freeze({
  type: N.AKAD_RESCHEDULED,
  title: 'BHAP · Jadwal akad diubah',
  body: 'Akad kredit {no} diubah menjadi {waktu} di {cabang}. Buka detail untuk membaca catatan petugas dan SPK.',
});

/**
 * Perpindahan internal analis <-> pemutus tidak diberitahukan ke nasabah
 * (35 §9): masuk PENDING_APPROVAL, dan PENDING_APPROVAL -> UNDER_REVIEW.
 * Nasabah tetap melihat "Sedang ditinjau".
 */
function isInternalTransition(fromStatus, toStatus) {
  return toStatus === S.PENDING_APPROVAL || (fromStatus === S.PENDING_APPROVAL && toStatus === S.UNDER_REVIEW);
}

function inboxCopyFor(toStatus, { rescheduled = false } = {}) {
  if (rescheduled) return RESCHEDULED_COPY;
  return Object.hasOwn(INBOX_COPY, toStatus) ? INBOX_COPY[toStatus] : null;
}

export { INBOX_COPY, RESCHEDULED_COPY, inboxCopyFor, isInternalTransition };
