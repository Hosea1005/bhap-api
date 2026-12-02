'use strict';

const { z } = require('zod');
const { id, booleanish } = require('./common.schemas');

const addPropertyImage = z.object({
  isPrimary: booleanish.optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
});

const propertyImageParams = z.object({ id, imageId: id });

module.exports = {
  addPropertyImage,
  propertyImageParams,
};
