'use strict';

const { z } = require('zod');
const { APPROVAL_ACTION } = require('../../../domain/constants');

const decide = z.object({
  action: z.nativeEnum(APPROVAL_ACTION),
  notes: z.string().trim().max(1000).optional(),
});

module.exports = {
  decide,
};
