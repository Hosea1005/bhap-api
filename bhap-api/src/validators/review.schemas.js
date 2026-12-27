import { z } from 'zod';
import { dateOnly, booleanish } from './common.schemas.js';
import { APPROVAL_ACTION, DOCUMENT_TYPE } from '../constants.js';

const NOTE_MIN = 5;
// L3 REQUEST_REVISION: catatan untuk analis harus menjelaskan apa yang dicek.
const APPROVER_REVISION_NOTE_MIN = 10;

const requestedDoc = z.object({
  docType: z.nativeEnum(DOCUMENT_TYPE),
  reason: z.string().trim().min(NOTE_MIN, 'Alasan minimal 5 karakter.').max(500),
});

/**
 * L1 (analis). Catatan wajib (>= 5 karakter) untuk SEMUA aksi: untuk APPROVE
 * itu catatan rekomendasi bagi pemutus. REQUEST_REVISION juga wajib menyebut
 * minimal satu dokumen. approvedAmount dari klien lama diabaikan (dibuang
 * zod), tidak ditolak (K2).
 */
const decide = z
  .object({
    action: z.nativeEnum(APPROVAL_ACTION),
    notes: z.string().trim().max(1000).optional(),
    requestedDocs: z.array(requestedDoc).max(4).optional(),
    dueDate: dateOnly.optional(),
    suggestions: z.array(z.string().trim().min(1).max(300)).max(10).optional(),
  })
  .superRefine((value, ctx) => {
    if ((value.notes ?? '').length < NOTE_MIN) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notes'],
        message:
          value.action === APPROVAL_ACTION.APPROVE
            ? 'Tulis catatan rekomendasi untuk pemutus, minimal 5 karakter.'
            : 'Catatan minimal 5 karakter.',
      });
    }
    if (value.action === APPROVAL_ACTION.REQUEST_REVISION && !value.requestedDocs?.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['requestedDocs'],
        message: 'Pilih minimal satu dokumen yang perlu diperbaiki.',
      });
    }
  });

/**
 * L3 (pemutus). REQUEST_REVISION: catatan wajib >= 10 karakter. REJECT: wajib
 * >= 5. APPROVE: opsional, kecuali risiko tinggi (diperiksa service karena
 * butuh skor terakhir).
 */
const approverDecision = z
  .object({
    action: z.nativeEnum(APPROVAL_ACTION),
    notes: z.string().trim().max(1000).optional(),
  })
  .superRefine((value, ctx) => {
    const length = (value.notes ?? '').length;
    if (value.action === APPROVAL_ACTION.REQUEST_REVISION && length < APPROVER_REVISION_NOTE_MIN) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notes'],
        message: 'Tulis apa yang perlu dicek analis, minimal 10 karakter.',
      });
    }
    if (value.action === APPROVAL_ACTION.REJECT && length < NOTE_MIN) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notes'],
        message: 'Tulis alasan penolakan, minimal 5 karakter.',
      });
    }
  });

const draftNotes = z.object({
  action: z.nativeEnum(APPROVAL_ACTION),
});

/** GET /applications/:id/prediction. narrative=true menambah ringkasan AI. */
const prediction = z.object({
  narrative: booleanish.optional(),
});

export {
  decide,
  approverDecision,
  draftNotes,
  prediction,
};
