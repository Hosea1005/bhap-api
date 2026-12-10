import { z } from 'zod';
import { booleanish } from './common.schemas.js';

const listBranches = z.object({
  city: z.string().trim().max(100).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  includeInactive: booleanish.optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
});

const createBranch = z.object({
  name: z.string().trim().min(3).max(150),
  address: z.string().trim().min(5).max(300),
  city: z.string().trim().min(2).max(100),
  isActive: z.boolean().optional(),
  estimatedProcessingDays: z.coerce.number().int().min(1).max(90).nullable().optional(),
});

const updateBranch = createBranch.partial();

export { listBranches, createBranch, updateBranch };
