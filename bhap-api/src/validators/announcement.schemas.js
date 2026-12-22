import { z } from 'zod';
import { booleanish } from './common.schemas.js';
import { ANNOUNCEMENT_CATEGORY } from '../constants.js';

// Id dokumen Firestore. Huruf dan angka saja, supaya tidak bisa menunjuk ke
// koleksi lain lewat "/" atau "..".
const announcementIdParam = z.object({
  id: z.string().regex(/^[A-Za-z0-9]{1,64}$/, 'Id pengumuman tidak valid.'),
});

const listAnnouncements = z.object({
  includeInactive: booleanish.optional(),
});

// ISO 8601 dengan zona waktu, mis. 2027-01-31T23:59:59+07:00.
const expiresAt = z
  .string()
  .datetime({ offset: true, message: 'Format waktu harus ISO 8601 dengan zona waktu.' })
  .transform((value) => new Date(value));

const fields = {
  title: z.string().trim().min(3).max(120),
  body: z.string().trim().min(10).max(2000),
  category: z.enum(Object.values(ANNOUNCEMENT_CATEGORY)),
  isPinned: z.boolean(),
  isActive: z.boolean(),
  expiresAt: expiresAt.nullable(),
  // Kirim push ke semua HP. Hanya berlaku bila pengumuman tampil.
  notify: z.boolean(),
};

const notInPast = (value) => !value.expiresAt || value.expiresAt.getTime() > Date.now();
const notInPastMessage = { message: 'expiresAt harus di masa depan.', path: ['expiresAt'] };

const createAnnouncement = z
  .object({
    title: fields.title,
    body: fields.body,
    category: fields.category.optional(),
    isPinned: fields.isPinned.optional(),
    isActive: fields.isActive.optional(),
    expiresAt: fields.expiresAt.optional(),
    notify: fields.notify.optional(),
  })
  .refine(notInPast, notInPastMessage);

const updateAnnouncement = z
  .object(fields)
  .partial()
  .refine((value) => Object.keys(value).some((key) => key !== 'notify'), {
    message: 'Kirim minimal satu field yang diubah.',
  })
  .refine(notInPast, notInPastMessage);

export { announcementIdParam, listAnnouncements, createAnnouncement, updateAnnouncement };
