import { z } from 'zod';
import { id, money, pagination, dateOnly, csv } from './common.schemas.js';
import {
  EMPLOYMENT_STATUS,
  APPLICATION_STATUS,
  DP_SOURCE,
  MARITAL_STATUS,
  CONFIRMATION_CHANNEL,
} from '../constants.js';

/**
 * I1. Rentang DP/tenor/umur yang berlaku diperiksa service terhadap parameter
 * simulasi (G4) dan dijawab 422; di sini hanya bentuk dan batas mutlak.
 */
const createApplication = z.object({
  propertiesId: id,
  ratesId: id,
  branchesId: id,
  tenorMonths: z.coerce.number().int().min(1).max(600),
  dpPercentage: z.coerce.number().min(0).max(100),
  dpSource: z.nativeEnum(DP_SOURCE),
  // > 0 diperiksa service (422, aturan 8), bukan di sini (400).
  monthlyIncome: z.coerce.number().min(0).max(999_999_999_999_999),
  existingInstallment: z.coerce.number().min(0).max(999_999_999_999_999).default(0),
  birthDate: dateOnly,
  maritalStatus: z.nativeEnum(MARITAL_STATUS),
  address: z.string().trim().min(10, 'Alamat minimal 10 karakter.').max(500),
  employmentStatus: z.nativeEnum(EMPLOYMENT_STATUS),
  companyName: z
    .string({ required_error: 'Isi nama perusahaan atau usaha.' })
    .trim()
    .min(2, 'Isi nama perusahaan atau usaha.')
    .max(150),
  position: z.string().trim().max(100).optional(),
  // ck_gry_applications_empdur: minimal 0, kolomnya NUMBER(4). < 12 bulan
  // hanya peringatan di klien, tidak ditolak.
  employmentDurationMonths: z.coerce.number().int().min(0).max(9999),
  statementsAccepted: z.literal(true, {
    errorMap: () => ({ message: 'Setujui pernyataan dulu sebelum mengirim pengajuan.' }),
  }),
  previousApplicationsId: id.optional(),
  reuseDocumentIds: z.array(id).max(4).optional(),
  // B1: id dari POST /confirmations yang sudah APPROVED. Wajib bila
  // REQUIRE_APPLICATION_CONFIRMATION=true.
  confirmationId: z.string().trim().min(1).max(40).optional(),
});

const SORTS = [
  'submittedAt', '-submittedAt', 'decidedAt', '-decidedAt',
  // Antrean pemutus dan Administrasi Kredit (35 §4).
  'submittedForApprovalAt', '-submittedForApprovalAt', 'akadScheduledAt', '-akadScheduledAt',
];

const searchApplications = pagination.extend({
  // "UNDER_REVIEW,DOCUMENT_VERIFICATION" -> ['UNDER_REVIEW', 'DOCUMENT_VERIFICATION']
  status: csv(z.nativeEnum(APPLICATION_STATUS)).optional(),
  city: z.string().trim().max(100).optional(),
  branchesId: id.optional(),
  appUsersId: id.optional(),
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  q: z.string().trim().min(1).max(100).optional(),
  sort: z.enum(SORTS).optional(),
});

const requestConfirmation = z.object({
  channel: z.nativeEnum(CONFIRMATION_CHANNEL),
  // M: hasil verifikasi PIN di wondr. PIN sendiri tidak pernah dikirim ke BHAP.
  wondrConfirmationToken: z.string().trim().min(1).max(500).optional(),
});

const confirmationId = z.string().trim().min(1).max(40);
const confirmationParams = z.object({ id, confirmationId });

// B1: konfirmasi sebelum pengajuan, body sama dengan I4.
const preConfirmationParams = z.object({ confirmationId });

export {
  createApplication,
  searchApplications,
  requestConfirmation,
  confirmationParams,
  preConfirmationParams,
};
