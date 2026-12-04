import { z } from 'zod';

/**
 * NIK diterima lewat body request, bukan dibaca dari kolom tersimpan --
 * gry_app_users/gry_applications tidak punya kolom NIK (lihat sql/01-ddl.sql).
 */
const nik = z.string().trim().regex(/^\d{16}$/, 'NIK harus 16 digit angka.');

const verifyIdentity = z.object({ nik });

const checkCreditBureau = z.object({ nik });

export { verifyIdentity, checkCreditBureau };
