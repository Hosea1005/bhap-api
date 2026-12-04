import { z } from 'zod';
import { id, booleanish } from './common.schemas.js';

const addPropertyImage = z.object({
  isPrimary: booleanish.optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
});

const propertyImageParams = z.object({ id, imageId: id });

export {
  addPropertyImage,
  propertyImageParams,
};
