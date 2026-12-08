import { z } from 'zod';
import { dateOnly } from './common.schemas.js';

/** Periode berdasarkan tanggal pengajuan dikirim; kedua ujung inklusif. */
const dashboardPeriod = z
  .object({ from: dateOnly.optional(), to: dateOnly.optional() })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: 'from tidak boleh sesudah to.',
    path: ['from'],
  });

export { dashboardPeriod };
