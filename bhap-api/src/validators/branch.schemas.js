import { z } from 'zod';
import { booleanish, id } from './common.schemas.js';

const latitude = z.coerce.number().min(-90).max(90);
const longitude = z.coerce.number().min(-180).max(180);

const listBranches = z
  .object({
    city: z.string().trim().max(100).optional(),
    q: z.string().trim().min(1).max(100).optional(),
    includeInactive: booleanish.optional(),
    pageSize: z.coerce.number().int().min(1).max(200).optional(),
    // A2: titik asal untuk distanceKm. propertiesId (lokasi rumah) atau latitude+longitude.
    propertiesId: id.optional(),
    latitude: latitude.optional(),
    longitude: longitude.optional(),
  })
  .refine((value) => (value.latitude === undefined) === (value.longitude === undefined), {
    message: 'latitude dan longitude harus dikirim bersama.',
    path: ['longitude'],
  });

const createBranch = z.object({
  name: z.string().trim().min(3).max(150),
  address: z.string().trim().min(5).max(300),
  city: z.string().trim().min(2).max(100),
  isActive: z.boolean().optional(),
  estimatedProcessingDays: z.coerce.number().int().min(1).max(90).nullable().optional(),
  latitude: latitude.nullable().optional(),
  longitude: longitude.nullable().optional(),
});

const pairedCoordinates = (value) =>
  (value.latitude === undefined) === (value.longitude === undefined) &&
  (value.latitude === null) === (value.longitude === null);
const pairedMessage = { message: 'latitude dan longitude harus dikirim bersama.', path: ['longitude'] };

const updateBranch = createBranch.partial().refine(pairedCoordinates, pairedMessage);
const createBranchBody = createBranch.refine(pairedCoordinates, pairedMessage);

export { listBranches, createBranchBody as createBranch, updateBranch };
