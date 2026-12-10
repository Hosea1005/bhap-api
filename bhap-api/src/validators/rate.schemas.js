import { z } from 'zod';
import { booleanish, dateOnly } from './common.schemas.js';

const tenor = z.coerce.number().int().min(12).max(360);

const rateFields = {
  rateName: z.string().trim().min(3).max(100),
  // ck_gry_rates_interest: lebih dari 0, kurang dari 100.
  interestRate: z.coerce.number().gt(0).lt(100),
  // Masa bunga tetap (bulan). null = bunga mengambang sejak awal.
  fixedPeriodMonths: z.coerce.number().int().min(1).max(360).nullable(),
  minTenorMonths: tenor,
  maxTenorMonths: tenor,
  isActive: z.boolean(),
  effectiveDate: dateOnly,
};

const createRate = z
  .object({
    ...rateFields,
    fixedPeriodMonths: rateFields.fixedPeriodMonths.optional(),
    isActive: rateFields.isActive.optional(),
    effectiveDate: rateFields.effectiveDate.optional(),
  })
  .refine((value) => value.maxTenorMonths >= value.minTenorMonths, {
    message: 'Tenor maksimum tidak boleh lebih kecil dari tenor minimum.',
    path: ['maxTenorMonths'],
  });

const updateRate = z.object({
  rateName: rateFields.rateName.optional(),
  interestRate: rateFields.interestRate.optional(),
  fixedPeriodMonths: rateFields.fixedPeriodMonths.optional(),
  minTenorMonths: tenor.optional(),
  maxTenorMonths: tenor.optional(),
  isActive: z.boolean().optional(),
});

const listRates = z.object({ includeInactive: booleanish.optional() });

export {
  createRate,
  updateRate,
  listRates,
};
