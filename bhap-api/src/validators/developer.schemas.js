import { z } from 'zod';
import { phone } from './common.schemas.js';

const createDeveloper = z.object({
  name: z.string().trim().min(3).max(150),
  contactPerson: z.string().trim().max(150).optional(),
  phone,
});

const updateDeveloper = createDeveloper.partial().extend({
  isActive: z.boolean().optional(),
});

export {
  createDeveloper,
  updateDeveloper,
};
