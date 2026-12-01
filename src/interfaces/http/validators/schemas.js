'use strict';

const { z } = require('zod');

const {
  ROLES,
  PROPERTY_STATUS,
  DOCUMENT_TYPE,
  DOCUMENT_STATUS,
  EMPLOYMENT_STATUS,
  APPROVAL_ACTION,
  SIMULATION_TYPE,
  APPLICATION_STATUS,
} = require('../../../domain/constants');

/**
 * Skema validasi untuk seluruh endpoint.
 *
 * Batas angka di sini sengaja dibuat sama dengan CHECK di 01-ddl.sql. Tujuannya
 * bukan menggantikan constraint -- database tetap penjaga terakhir -- tapi
 * memberi pesan yang menyebut nama field, alih-alih ORA-02290 yang hanya
 * menyebut nama constraint.
 */

const id = z.coerce.number().int().positive();
const money = z.coerce.number().positive().max(999_999_999_999_999);
const percent = z.coerce.number().min(0).max(100);

const pagination = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).optional(),
});

const idParam = z.object({ id });

// 'true'/'false' dari query string menjadi boolean sungguhan.
const booleanish = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((value) => value === true || value === 'true');

const email = z.string().trim().toLowerCase().email().max(150);
const password = z.string().min(8).max(100);
const phone = z.string().trim().max(25).optional();

// ------------------------------------------------------------------- auth

const register = z.object({
  name: z.string().trim().min(3).max(150),
  email,
  password,
  phone,
});

const login = z.object({ email, password: z.string().min(1) });

const refresh = z.object({ refreshToken: z.string().min(1) });

const updateProfile = z
  .object({ name: z.string().trim().min(3).max(150).optional(), phone })
  // Minimal satu field: PATCH kosong hampir selalu bug di sisi klien, dan
  // membalas 200 untuk permintaan yang tidak mengubah apa pun menyembunyikannya.
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Tidak ada field yang diubah.',
  });

const changePassword = z.object({
  currentPassword: z.string().min(1),
  newPassword: password,
});

const listUsers = pagination.extend({
  role: z.nativeEnum(ROLES).optional(),
  isActive: booleanish.optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

const setUserStatus = z.object({ isActive: z.boolean() });

// ------------------------------------------------------- developers & rates

const createDeveloper = z.object({
  name: z.string().trim().min(3).max(150),
  contactPerson: z.string().trim().max(150).optional(),
  phone,
});

const updateDeveloper = createDeveloper.partial().extend({
  isActive: z.boolean().optional(),
});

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

// ------------------------------------------------------------- properties

const searchProperties = pagination.extend({
  city: z.string().trim().max(100).optional(),
  province: z.string().trim().max(100).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  developersId: id.optional(),
  // 'ALL' melewati penyaringan status, dipakai ADMIN.
  status: z.union([z.nativeEnum(PROPERTY_STATUS), z.literal('ALL')]).optional(),
  q: z.string().trim().min(1).max(200).optional(),
});

const createProperty = z.object({
  developersId: id,
  name: z.string().trim().min(3).max(200),
  price: money,
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().min(2).max(100),
  province: z.string().trim().min(2).max(100),
  description: z.string().max(100_000).optional(),
  status: z.nativeEnum(PROPERTY_STATUS).optional(),
});

const updateProperty = createProperty.partial();

const setPropertyStatus = z.object({ status: z.nativeEnum(PROPERTY_STATUS) });

const addPropertyImage = z.object({
  isPrimary: booleanish.optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
});

const propertyImageParams = z.object({ id, imageId: id });

// ------------------------------------------------------------- simulations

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

// ------------------------------------------------------------ applications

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

const uploadDocument = z.object({ docType: z.nativeEnum(DOCUMENT_TYPE) });

const verifyDocument = z
  .object({
    verificationStatus: z.enum([DOCUMENT_STATUS.VERIFIED, DOCUMENT_STATUS.REJECTED]),
    rejectionReason: z.string().trim().min(3).max(500).optional(),
  })
  .refine(
    (value) =>
      value.verificationStatus !== DOCUMENT_STATUS.REJECTED || Boolean(value.rejectionReason),
    {
      message: 'Dokumen yang ditolak wajib disertai alasan.',
      path: ['rejectionReason'],
    }
  );

const documentParams = z.object({ id, docId: id });

const decide = z.object({
  action: z.nativeEnum(APPROVAL_ACTION),
  notes: z.string().trim().max(1000).optional(),
});

module.exports = {
  id,
  money,
  percent,
  pagination,
  idParam,
  register,
  login,
  refresh,
  updateProfile,
  changePassword,
  listUsers,
  setUserStatus,
  createDeveloper,
  updateDeveloper,
  createRate,
  updateRate,
  listRates,
  searchProperties,
  createProperty,
  updateProperty,
  setPropertyStatus,
  addPropertyImage,
  propertyImageParams,
  installment,
  affordability,
  saveSimulation,
  listSimulations,
  createApplication,
  searchApplications,
  uploadDocument,
  verifyDocument,
  documentParams,
  decide,
};
