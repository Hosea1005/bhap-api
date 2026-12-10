import { z } from 'zod';
import { id, dateOnly } from './common.schemas.js';

/** Periode berdasarkan tanggal pengajuan dikirim; kedua ujung inklusif. */
const dashboardPeriod = z
  .object({ from: dateOnly.optional(), to: dateOnly.optional(), branchesId: id.optional() })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: 'Tanggal awal tidak boleh sesudah tanggal akhir.',
    path: ['from'],
  });

export { dashboardPeriod };
