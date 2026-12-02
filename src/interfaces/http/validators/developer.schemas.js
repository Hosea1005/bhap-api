'use strict';

const { z } = require('zod');
const { phone } = require('./common.schemas');

const createDeveloper = z.object({
  name: z.string().trim().min(3).max(150),
  contactPerson: z.string().trim().max(150).optional(),
  phone,
});

const updateDeveloper = createDeveloper.partial().extend({
  isActive: z.boolean().optional(),
});

module.exports = {
  createDeveloper,
  updateDeveloper,
};
