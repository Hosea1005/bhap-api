import { AKAD_RULES } from '../constants.js';
import { wibParts, formatDateWib } from '../models/akad.js';

/**
 * Aturan jadwal akad (R1/R2, dokumen 35 §3). Fungsi murni; semua hari dan jam
 * dihitung dalam WIB.
 *
 *   - minimal H+3 dan paling lambat H+30 dari hari ini (tanggal WIB, bukan jam);
 *   - Senin-Jumat;
 *   - pukul 08.00-15.00 WIB, 15.00 tepat masih boleh (detik ikut dihitung:
 *     15.00.30 sudah lewat). Libur nasional tidak dicek.
 *
 * @returns {string|null} pesan untuk pengguna, atau null bila sah
 */
function akadScheduleProblem(scheduledAt, now = new Date()) {
  const at = scheduledAt instanceof Date ? scheduledAt : new Date(scheduledAt);
  if (Number.isNaN(at.getTime())) return 'Waktu akad tidak valid.';

  const target = wibParts(at);
  const earliest = wibParts(new Date(now.getTime() + AKAD_RULES.minDaysAhead * 24 * 60 * 60 * 1000));
  if (target.date < earliest.date) {
    return `Jadwal akad minimal ${AKAD_RULES.minDaysAhead} hari dari hari ini.`;
  }
  const latest = wibParts(new Date(now.getTime() + AKAD_RULES.maxDaysAhead * 24 * 60 * 60 * 1000));
  if (target.date > latest.date) {
    return `Jadwal akad paling lambat ${AKAD_RULES.maxDaysAhead} hari dari hari ini.`;
  }
  if (target.weekday === 0 || target.weekday === 6) {
    return 'Akad hanya bisa dijadwalkan Senin sampai Jumat.';
  }
  const seconds = (target.hour * 60 + target.minute) * 60 + at.getUTCSeconds();
  if (seconds < AKAD_RULES.firstMinuteWib * 60 || seconds > AKAD_RULES.lastMinuteWib * 60) {
    return 'Akad hanya bisa dijadwalkan pukul 08.00 sampai 15.00 WIB.';
  }
  return null;
}

/** Dua waktu sama sebagai waktu (bukan teks): zona waktunya bisa ditulis berbeda. */
function sameInstant(a, b) {
  return new Date(a).getTime() === new Date(b).getTime();
}

/**
 * R2 COMPLETE: boleh sejak tanggal akad (WIB), tidak harus menunggu jamnya.
 * @returns {string|null} pesan untuk pengguna, atau null bila boleh
 */
function completionProblem(scheduledAt, now = new Date()) {
  if (wibParts(now).date >= wibParts(scheduledAt).date) return null;
  return `Akad baru bisa ditandai selesai mulai ${formatDateWib(scheduledAt)}.`;
}

export { akadScheduleProblem, sameInstant, completionProblem };
