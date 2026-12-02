'use strict';

const { z } = require('zod');

// Regex saja meloloskan 2026-02-30, yang baru ditolak Oracle sebagai 500.
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
  }, 'Tanggal tidak ada di kalender.');

/** Periode berdasarkan tanggal pengajuan dikirim; kedua ujung inklusif. */
const dashboardPeriod = z
  .object({ from: date.optional(), to: date.optional() })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: 'from tidak boleh sesudah to.',
    path: ['from'],
  });

module.exports = { dashboardPeriod };
