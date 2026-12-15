import { z } from 'zod';
import { id, money, pagination, csv } from './common.schemas.js';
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

// A4: beberapa nilai dipisah koma, mis. city=Bekasi,Bogor&type=RUMAH,RUKO.
const manyOf = (item) =>
  csv(item).refine((values) => values.length <= 20, { message: 'Maksimal 20 nilai.' });

const searchProperties = pagination.extend({
  q: z.string().trim().min(1).max(200).optional(),
  city: manyOf(z.string().trim().min(1).max(100)).optional(),
  province: manyOf(z.string().trim().min(1).max(100)).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  minBedrooms: count.optional(),
  developersId: id.optional(),
  type: manyOf(z.nativeEnum(PROPERTY_TYPE)).optional(),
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
  // A1: jumlah unit yang dijual. Tidak dikirim/null = tanpa batas.
  unitQuota: z.coerce.number().int().min(1).max(999_999).nullable().optional(),
  // A2: koordinat WGS84, dikirim berpasangan.
  latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
  longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
});

/** latitude dan longitude dikirim bersama (keduanya angka atau keduanya null). */
const pairedCoordinates = (value, ctx) => {
  const hasLat = value.latitude !== undefined;
  const hasLng = value.longitude !== undefined;
  if (hasLat !== hasLng || (hasLat && (value.latitude === null) !== (value.longitude === null))) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [hasLat ? 'longitude' : 'latitude'],
      message: 'latitude dan longitude harus dikirim bersama.',
    });
  }
};

// D: field opsional ini boleh null di PATCH untuk mengosongkannya.
const CLEARABLE = [
  'area', 'description', 'clusterTower', 'blockFloor', 'electricityWatt', 'hasPdamLine',
  'hasPhoneLine', 'certificateType', 'subsidyStatus',
];

const createPropertyBody = createProperty.superRefine(pairedCoordinates);

const updateProperty = createProperty
  .partial()
  .extend(Object.fromEntries(CLEARABLE.map((field) => [field, createProperty.shape[field].unwrap().nullable().optional()])))
  .superRefine(pairedCoordinates);

const setPropertyStatus = z.object({ status: z.nativeEnum(PROPERTY_STATUS) });

export {
  searchProperties,
  CLEARABLE as CLEARABLE_PROPERTY_FIELDS,
  createPropertyBody as createProperty,
  updateProperty,
  setPropertyStatus,
};
