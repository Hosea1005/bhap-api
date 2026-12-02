'use strict';

const { z } = require('zod');
const { pagination, booleanish } = require('./common.schemas');

const createRate = z
  .object({
    rateName: z.string().trim().min(3).max(100),
    // ck_gry_rates_interest: lebih dari 0, kurang dari 100.
    interestRate: z.coerce.number().gt(0).lt(100),
    minTenorMonths: z.coerce.number().int().min(12).max(360),
    maxTenorMonths: z.coerce.number().int().min(12).max(360),
    effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .refine((value) => value.maxTenorMonths >= value.minTenorMonths, {
    message: 'Tenor maksimum tidak boleh lebih kecil dari tenor minimum.',
    path: ['maxTenorMonths'],
  });

const updateRate = z.object({
  rateName: z.string().trim().min(3).max(100).optional(),
  interestRate: z.coerce.number().gt(0).lt(100).optional(),
  minTenorMonths: z.coerce.number().int().min(12).max(360).optional(),
  maxTenorMonths: z.coerce.number().int().min(12).max(360).optional(),
  isActive: z.boolean().optional(),
});

const listRates = pagination.extend({ includeInactive: booleanish.optional() });

module.exports = {
  createRate,
  updateRate,
  listRates,
};
