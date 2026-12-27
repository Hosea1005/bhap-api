import { z } from 'zod';
import { id } from './common.schemas.js';
import { AKAD_ACTION } from '../constants.js';

/**
 * R1/R2. Bentuk dan panjang di sini (400); aturan H+3, hari kerja, dan jam
 * WIB diperiksa AkadService karena butuh jam sekarang dan, untuk R2, jadwal
 * yang sedang berlaku.
 */

// ISO-8601 dengan zona waktu (Z atau +07:00). Tanpa zona ditolak: tidak jelas
// WIB atau UTC.
const scheduledAt = z
  .string({ required_error: 'Isi tanggal dan jam akad.' })
  .datetime({ offset: true, message: 'Format waktu harus ISO-8601 dengan zona waktu, mis. 2026-12-14T10:00:00+07:00.' })
  .transform((value) => new Date(value));

const scheduleFields = {
  scheduledAt,
  branchesId: id,
  notaryName: z.string().trim().min(3, 'Nama notaris minimal 3 karakter.').max(150),
  // Dibaca nasabah.
  notes: z.string().trim().min(5, 'Catatan untuk nasabah minimal 5 karakter.').max(1000),
};

const scheduleAkad = z.object(scheduleFields);

const updateAkad = z.discriminatedUnion('action', [
  z.object({
    action: z.literal(AKAD_ACTION.RESCHEDULE),
    reason: z.string().trim().min(5, 'Alasan perubahan minimal 5 karakter.').max(500),
    ...scheduleFields,
  }),
  z.object({ action: z.literal(AKAD_ACTION.COMPLETE) }),
]);

export { scheduleAkad, updateAkad };
