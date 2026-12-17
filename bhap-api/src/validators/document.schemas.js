import { z } from 'zod';
import { id } from './common.schemas.js';
import { DOCUMENT_TYPE, DOCUMENT_STATUS, EXTRACTABLE_DOCUMENT_TYPES } from '../constants.js';

const uploadDocument = z.object({ docType: z.nativeEnum(DOCUMENT_TYPE) });

// OCR saat unggah: hanya jenis yang bisa dibaca AI (REKENING_KORAN belum).
const extractDocument = z.object({
  docType: z.enum(EXTRACTABLE_DOCUMENT_TYPES, {
    message: `Jenis dokumen harus salah satu dari: ${EXTRACTABLE_DOCUMENT_TYPES.join(', ')}.`,
  }),
});

const verifyDocument = z
  .object({
    verificationStatus: z.enum([DOCUMENT_STATUS.VERIFIED, DOCUMENT_STATUS.REJECTED]),
    rejectionReason: z.string().trim().min(5, 'Alasan penolakan minimal 5 karakter.').max(500).optional(),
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

export {
  uploadDocument,
  extractDocument,
  verifyDocument,
  documentParams,
};
