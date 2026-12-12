import { z } from 'zod';
import { id, money, pagination } from './common.schemas.js';
import { CERTIFICATE_TYPE, PROPERTY_STATUS, PROPERTY_TYPE, SUBSIDY_STATUS } from '../constants.js';

const count = z.coerce.number().int().min(0).max(99);
const squareMeters = z.coerce.number().int().min(1).max(9_999_999);

// Fasilitas: nama bebas, urutan array = urutan tampil. Duplikat (beda huruf
// besar/kecil pun) ditolak supaya UNIQUE (properties_id, name) tidak bentrok.
const facilities = z
  .array(z.string().trim().min(2).max(100))
  .max(30)
  .superRefine((names, ctx) => {
    const seen = new Set();
    names.forEach((name, index) => {
      const key = name.toLocaleUpperCase('id-ID');
      if (seen.has(key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index], message: `Fasilitas "${name}" ditulis dua kali.` });
      }
      seen.add(key);
    });
  });

const searchProperties = pagination.extend({
  q: z.string().trim().min(1).max(200).optional(),
  city: z.string().trim().max(100).optional(),
  province: z.string().trim().max(100).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  minBedrooms: count.optional(),
  developersId: id.optional(),
  type: z.nativeEnum(PROPERTY_TYPE).optional(),
  // 'ALL' melewati penyaringan status; SOLD/INACTIVE/ALL hanya ADMIN.
  status: z.union([z.nativeEnum(PROPERTY_STATUS), z.literal('ALL')]).optional(),
  sort: z.enum(['price', '-price', 'newest']).optional(),
});

// F4: area dan description opsional, sisanya wajib.
const createProperty = z.object({
  name: z.string().trim().min(3).max(200),
  developersId: id,
  price: money,
  city: z.string().trim().min(2).max(100),
  province: z.string().trim().min(2).max(100),
  area: z.string().trim().min(2).max(100).optional(),
  address: z.string().trim().min(5).max(300),
  description: z.string().max(100_000).optional(),
  // 0 sah untuk ruko.
  bedrooms: count,
  bathrooms: count,
  landArea: squareMeters,
  buildingArea: squareMeters,
  type: z.nativeEnum(PROPERTY_TYPE),
  status: z.nativeEnum(PROPERTY_STATUS).optional(),
  // Informasi properti F2 (sql/15-property-detail.sql), semuanya opsional.
  clusterTower: z.string().trim().min(1).max(100).optional(),
  blockFloor: z.string().trim().min(1).max(50).optional(),
  electricityWatt: z.coerce.number().int().min(1).max(999_999).optional(),
  hasPdamLine: z.boolean().optional(),
  hasPhoneLine: z.boolean().optional(),
  certificateType: z.nativeEnum(CERTIFICATE_TYPE).optional(),
  subsidyStatus: z.nativeEnum(SUBSIDY_STATUS).optional(),
  // PATCH: bila dikirim, mengganti seluruh daftar; [] mengosongkan.
  facilities: facilities.optional(),
});

const updateProperty = createProperty.partial();

const setPropertyStatus = z.object({ status: z.nativeEnum(PROPERTY_STATUS) });

export {
  searchProperties,
  createProperty,
  updateProperty,
  setPropertyStatus,
};
