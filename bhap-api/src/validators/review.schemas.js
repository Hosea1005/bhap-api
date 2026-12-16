import { z } from 'zod';
import { dateOnly, money, booleanish } from './common.schemas.js';
import { APPROVAL_ACTION, DOCUMENT_TYPE } from '../constants.js';

const NOTE_MIN = 5;

const requestedDoc = z.object({
  docType: z.nativeEnum(DOCUMENT_TYPE),
  reason: z.string().trim().min(NOTE_MIN, 'Alasan minimal 5 karakter.').max(500),
});

/**
 * L1. Catatan wajib (>= 5 karakter) untuk REJECT dan REQUEST_REVISION;
 * REQUEST_REVISION juga wajib menyebut minimal satu dokumen. Catatan untuk
 * APPROVE berisiko HIGH diperiksa service (butuh skor terakhir).
 */
const decide = z
  .object({
    action: z.nativeEnum(APPROVAL_ACTION),
    notes: z.string().trim().max(1000).optional(),
    requestedDocs: z.array(requestedDoc).max(4).optional(),
    dueDate: dateOnly.optional(),
    approvedAmount: money.optional(),
    suggestions: z.array(z.string().trim().min(1).max(300)).max(10).optional(),
  })
  .superRefine((value, ctx) => {
    const needsNote = value.action !== APPROVAL_ACTION.APPROVE;
    if (needsNote && (value.notes ?? '').length < NOTE_MIN) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notes'],
        message: 'Catatan minimal 5 karakter.',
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

const draftNotes = z.object({
  action: z.nativeEnum(APPROVAL_ACTION),
});

/** GET /applications/:id/prediction. narrative=true menambah ringkasan AI. */
const prediction = z.object({
  narrative: booleanish.optional(),
});

export {
  decide,
  draftNotes,
  prediction,
};
