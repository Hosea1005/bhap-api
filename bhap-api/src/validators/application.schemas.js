import { z } from 'zod';
import { id, money, pagination, dateOnly } from './common.schemas.js';
import { EMPLOYMENT_STATUS, APPLICATION_STATUS } from '../constants.js';

const createApplication = z.object({
  propertiesId: id,
  ratesId: id,
  tenorMonths: z.coerce.number().int().min(12).max(360),
  dpPercentage: z.coerce.number().min(10).max(90),
  monthlyIncome: money,
  existingInstallment: z.coerce.number().min(0).optional(),
  birthDate: dateOnly,
  employmentStatus: z.nativeEnum(EMPLOYMENT_STATUS),
  // ck_gry_applications_empdur: minimal 0, kolomnya NUMBER(4).
  employmentDurationMonths: z.coerce.number().int().min(0).max(9999),
});

const searchApplications = pagination.extend({
  status: z.nativeEnum(APPLICATION_STATUS).optional(),
  city: z.string().trim().max(100).optional(),
  appUsersId: id.optional(),
  from: dateOnly.optional(),
  to: dateOnly.optional(),
});

export {
  createApplication,
  searchApplications,
};
