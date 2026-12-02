'use strict';

const { z } = require('zod');
const { id, money, pagination } = require('./common.schemas');
const { PROPERTY_STATUS } = require('../../../domain/constants');

const searchProperties = pagination.extend({
  city: z.string().trim().max(100).optional(),
  province: z.string().trim().max(100).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  developersId: id.optional(),
  // 'ALL' melewati penyaringan status, dipakai ADMIN.
  status: z.union([z.nativeEnum(PROPERTY_STATUS), z.literal('ALL')]).optional(),
  q: z.string().trim().min(1).max(200).optional(),
});

const createProperty = z.object({
  developersId: id,
  name: z.string().trim().min(3).max(200),
  price: money,
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().min(2).max(100),
  province: z.string().trim().min(2).max(100),
  description: z.string().max(100_000).optional(),
  status: z.nativeEnum(PROPERTY_STATUS).optional(),
});

const updateProperty = createProperty.partial();

const setPropertyStatus = z.object({ status: z.nativeEnum(PROPERTY_STATUS) });

module.exports = {
  searchProperties,
  createProperty,
  updateProperty,
  setPropertyStatus,
};
