import { z } from 'zod';
import { id, booleanish } from './common.schemas.js';

const displayOrder = z.coerce.number().int().min(0).max(999);

// F7 multipart: isPrimary "true"|"false". displayOrder (sortOrder nama lama).
const addPropertyImage = z.object({
  isPrimary: booleanish.optional(),
  displayOrder: displayOrder.optional(),
  sortOrder: displayOrder.optional(),
});

const propertyImageParams = z.object({ id, imageId: id });

export {
  addPropertyImage,
  propertyImageParams,
};
