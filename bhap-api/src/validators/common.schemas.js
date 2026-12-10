import { z } from 'zod';
import './errorMap.js';

/**
 * Skema validasi untuk seluruh endpoint.
 *
 * Batas angka di sini sengaja dibuat sama dengan CHECK di 01-ddl.sql. Tujuannya
 * bukan menggantikan constraint -- database tetap penjaga terakhir -- tapi
 * memberi pesan yang menyebut nama field, alih-alih ORA-02290 yang hanya
 * menyebut nama constraint.
 */

const id = z.coerce.number().int().positive();

const money = z.coerce.number().positive().max(999_999_999_999_999);

const percent = z.coerce.number().min(0).max(100);

const pagination = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).optional(),
});

const idParam = z.object({ id });

// 'true'/'false' dari query string menjadi boolean sungguhan.
const booleanish = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((value) => value === true || value === 'true');

const email = z.string().trim().toLowerCase().email().max(150);

const password = z.string().min(8).max(100);

// Handoff §6: HP 8–15 digit. Spasi, tanda hubung, dan awalan + dibuang dulu.
const phone = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^\+?\d{8,15}$/, 'Nomor HP harus 8–15 digit.'))
  .optional();

// "A,B" dari query string menjadi ['A', 'B'].
const csv = (item) =>
  z.preprocess(
    (value) =>
      typeof value === 'string'
        ? value.split(',').map((part) => part.trim()).filter(Boolean)
        : value,
    z.array(item).min(1)
  );

// Regex saja meloloskan 2026-02-30, yang baru ditolak Oracle sebagai 500.
const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD.')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
  }, 'Tanggal tidak ada di kalender.');

export {
  id,
  money,
  percent,
  pagination,
  idParam,
  booleanish,
  email,
  password,
  phone,
  dateOnly,
  csv,
};
