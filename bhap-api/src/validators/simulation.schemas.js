import { z } from 'zod';
import { id, money, pagination } from './common.schemas.js';
import { SIMULATION_TYPE } from '../constants.js';

// Batas DP dan tenor yang berlaku dibaca dari parameter simulasi (G4) di
// service; di sini hanya batas mutlak yang dijaga constraint database.
const dpPercentage = z.coerce.number().min(0).max(100);
const tenorMonths = z.coerce.number().int().min(1).max(600);
const existingInstallment = z.coerce.number().min(0).optional();

const installmentFields = {
  propertiesId: id.optional(),
  propertyPrice: money.optional(),
  dpPercentage,
  tenorMonths,
  ratesId: id,
  monthlyIncome: money.optional(),
  existingInstallment,
};

const needsPrice = (value) => value.propertiesId !== undefined || value.propertyPrice !== undefined;
const priceMessage = { message: 'Pilih properti atau isi harga properti.', path: ['propertyPrice'] };

const installment = z.object(installmentFields).refine(needsPrice, priceMessage);

const affordability = z.object({
  monthlyIncome: money,
  existingInstallment,
  tenorMonths,
  ratesId: id,
  dpPercentage,
});

const saveSimulation = z
  .object({
    simulationType: z.nativeEnum(SIMULATION_TYPE),
    ...installmentFields,
  })
  .refine(
    (value) => value.simulationType !== SIMULATION_TYPE.INSTALLMENT || needsPrice(value),
    priceMessage
  )
  .refine(
    (value) => value.simulationType !== SIMULATION_TYPE.AFFORDABILITY || value.monthlyIncome !== undefined,
    { message: 'Penghasilan bulanan wajib diisi.', path: ['monthlyIncome'] }
  );

const listSimulations = pagination.extend({
  simulationType: z.nativeEnum(SIMULATION_TYPE).optional(),
});

const updateSimulationParameters = z
  .object({
    dsrLimitPercent: z.coerce.number().gt(0).max(100).optional(),
    dpMinPercent: z.coerce.number().min(0).max(100).optional(),
    dpMaxPercent: z.coerce.number().min(0).max(100).optional(),
    tenorMinMonths: z.coerce.number().int().min(1).max(600).optional(),
    tenorMaxMonths: z.coerce.number().int().min(1).max(600).optional(),
    minAgeYears: z.coerce.number().int().min(17).max(80).optional(),
    maxFileSizeBytes: z.coerce.number().int().min(102_400).max(20_971_520).optional(),
    previewAssumption: z
      .object({
        dpPercent: z.coerce.number().min(0).max(100).optional(),
        tenorMonths: z.coerce.number().int().min(1).max(600).optional(),
        ratesId: id.optional(),
      })
      .optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine(
    (value) =>
      value.dpMinPercent === undefined ||
      value.dpMaxPercent === undefined ||
      value.dpMinPercent < value.dpMaxPercent,
    { message: 'DP minimum harus lebih kecil dari DP maksimum.', path: ['dpMinPercent'] }
  );

export {
  installment,
  affordability,
  saveSimulation,
  listSimulations,
  updateSimulationParameters,
};
