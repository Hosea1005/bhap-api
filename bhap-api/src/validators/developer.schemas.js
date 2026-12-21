import { z } from 'zod';
import { phone, email, dateOnly } from './common.schemas.js';

// E2: name, contactPerson, phone, email, address wajib; pksValidUntil boleh null.
const createDeveloper = z.object({
  name: z.string().trim().min(3).max(150),
  contactPerson: z.string().trim().min(2).max(150),
  phone,
  email,
  address: z.string().trim().min(5).max(300),
  pksValidUntil: dateOnly.nullable().optional(),
  // Logo diunggah terpisah lewat POST /developers/:id/logo.
  description: z.string().trim().min(10).max(2000).nullable().optional(),
});

const updateDeveloper = createDeveloper.partial().extend({
  isActive: z.boolean().optional(),
});

export {
  createDeveloper,
  updateDeveloper,
};
