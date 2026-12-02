'use strict';

const { z } = require('zod');
const { id, money, pagination } = require('./common.schemas');
const { EMPLOYMENT_STATUS, APPLICATION_STATUS } = require('../../../domain/constants');

const createApplication = z.object({
  propertiesId: id,
  ratesId: id,
  tenorMonths: z.coerce.number().int().min(12).max(360),
  dpPercentage: z.coerce.number().min(10).max(90),
  monthlyIncome: money,
  existingInstallment: z.coerce.number().min(0).optional(),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD'),
  employmentStatus: z.nativeEnum(EMPLOYMENT_STATUS),
  // ck_gry_applications_empdur: minimal 0, kolomnya NUMBER(4).
  employmentDurationMonths: z.coerce.number().int().min(0).max(9999),
});

const searchApplications = pagination.extend({
  status: z.nativeEnum(APPLICATION_STATUS).optional(),
  city: z.string().trim().max(100).optional(),
  appUsersId: id.optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

module.exports = {
  createApplication,
  searchApplications,
};
