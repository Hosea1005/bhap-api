'use strict';

const { z } = require('zod');
const { id } = require('./common.schemas');
const { DOCUMENT_TYPE, DOCUMENT_STATUS } = require('../../../domain/constants');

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

module.exports = {
  uploadDocument,
  verifyDocument,
  documentParams,
};
