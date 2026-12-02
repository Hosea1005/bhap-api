'use strict';

const { z } = require('zod');
const { id, money, pagination } = require('./common.schemas');
const { SIMULATION_TYPE } = require('../../../domain/constants');

const installment = z.object({
  propertyPrice: money,
  // ck_gry_applications_dp: 0 sampai 100. Batas 10-90 di sini adalah aturan
  // produk, lebih ketat dari constraint.
  dpPercentage: z.coerce.number().min(10).max(90),
  tenorMonths: z.coerce.number().int().min(12).max(360),
  ratesId: id,
});

const affordability = z.object({
  monthlyIncome: money,
  existingInstallment: z.coerce.number().min(0).optional(),
  tenorMonths: z.coerce.number().int().min(12).max(360),
  ratesId: id,
  dpPercentage: z.coerce.number().min(10).max(90),
});

const saveSimulation = z
  .object({
    simulationType: z.nativeEnum(SIMULATION_TYPE),
    propertiesId: id.optional(),
    propertyPrice: money.optional(),
    monthlyIncome: money.optional(),
    existingInstallment: z.coerce.number().min(0).optional(),
    dpPercentage: z.coerce.number().min(10).max(90),
    tenorMonths: z.coerce.number().int().min(12).max(360),
    ratesId: id,
  })
  .refine(
    (value) =>
      value.simulationType === SIMULATION_TYPE.INSTALLMENT
        ? value.propertyPrice !== undefined
        : value.monthlyIncome !== undefined,
    {
      message:
        'INSTALLMENT membutuhkan propertyPrice, AFFORDABILITY membutuhkan monthlyIncome.',
      path: ['simulationType'],
    }
  );

const listSimulations = pagination.extend({
  simulationType: z.nativeEnum(SIMULATION_TYPE).optional(),
});

module.exports = {
  installment,
  affordability,
  saveSimulation,
  listSimulations,
};
