/**
 * Helper murni untuk jadwal akad dan SPK: format waktu WIB dan nomor surat.
 * Dipakai service (teks riwayat), repository (teks notifikasi), dan pembuat
 * PDF, supaya ketiganya menulis waktu yang sama persis.
 *
 * WIB = UTC+7 tanpa DST, jadi cukup digeser 7 jam lalu dibaca komponen UTC.
 */

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const pad = (n) => String(n).padStart(2, '0');

/** Komponen kalender WIB dari Date/ISO. */
function wibParts(value) {
  const date = value instanceof Date ? value : new Date(value);
  const wib = new Date(date.getTime() + WIB_OFFSET_MS);
  return {
    year: wib.getUTCFullYear(),
    month: wib.getUTCMonth(),
    day: wib.getUTCDate(),
    weekday: wib.getUTCDay(),
    hour: wib.getUTCHours(),
    minute: wib.getUTCMinutes(),
    // 'YYYY-MM-DD' tanggal WIB, bisa dibandingkan sebagai teks.
    date: `${wib.getUTCFullYear()}-${pad(wib.getUTCMonth() + 1)}-${pad(wib.getUTCDate())}`,
  };
}

/** 'Senin, 14 Desember 2026' */
function formatDateWib(value) {
  const p = wibParts(value);
  return `${HARI[p.weekday]}, ${p.day} ${BULAN[p.month]} ${p.year}`;
}

/** 'Senin, 14 Desember 2026 pukul 10.00 WIB' (format dokumen 35 §9). */
function formatAkadWib(value) {
  const p = wibParts(value);
  return `${formatDateWib(value)} pukul ${pad(p.hour)}.${pad(p.minute)} WIB`;
}

/** '14 Desember 2026' (tanggal terbit SPK). */
function formatShortDateWib(value) {
  const p = wibParts(value);
  return `${p.day} ${BULAN[p.month]} ${p.year}`;
}

/** 'YYYY-MM-DD' (kalender) -> 'Senin, 14 Desember 2026'. */
function formatCalendarDate(dateOnly) {
  return formatDateWib(new Date(`${dateOnly}T00:00:00+07:00`));
}

/**
 * Nomor SPK dari nomor pengajuan: token prefix pengajuan diganti 'SPK'
 * (KPR-2026-0008 -> SPK-2026-0008, SIM-KPR-00001 -> SIM-SPK-00001). Nomor
 * yang tidak memuat prefix diberi awalan 'SPK-'. Tidak butuh sequence baru.
 */
function letterNumberFor(applicationNumber, prefix = 'KPR') {
  const parts = String(applicationNumber).split('-');
  const index = parts.indexOf(prefix);
  if (index === -1) return `SPK-${applicationNumber}`.slice(0, 30);
  parts[index] = 'SPK';
  return parts.join('-');
}

export {
  WIB_OFFSET_MS,
  wibParts,
  formatDateWib,
  formatAkadWib,
  formatShortDateWib,
  formatCalendarDate,
  letterNumberFor,
};
