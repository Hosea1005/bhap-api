import test from 'node:test';
import assert from 'node:assert/strict';

import { z } from 'zod';

import { decide } from '../../src/validators/review.schemas.js';
import { updateSimulationParameters } from '../../src/validators/simulation.schemas.js';
import { indonesianErrorMap } from '../../src/validators/errorMap.js';
import { maskValue } from '../../src/utils/maskPii.js';
import { formatCalendarDate } from '../../src/models/akad.js';
import { scoreApplication, WEIGHTS } from '../../src/rules/creditScoring.js';

const messages = (result) => result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);

test('keputusan analis: REQUEST_REVISION wajib memilih dokumen; catatan pendek bukan APPROVE', () => {
  const revision = decide.safeParse({ action: 'REQUEST_REVISION', notes: 'Slip buram' });
  assert.equal(revision.success, false);
  assert.ok(messages(revision).includes('requestedDocs: Pilih minimal satu dokumen yang perlu diperbaiki.'), messages(revision).join('|'));
  const reject = decide.safeParse({ action: 'REJECT', notes: 'abc' });
  assert.ok(messages(reject).includes('notes: Catatan minimal 5 karakter.'));
});

test('parameter simulasi: DP minimum harus < maksimum', () => {
  const result = updateSimulationParameters.safeParse({ dpMinPercent: 50, dpMaxPercent: 40 });
  assert.equal(result.success, false);
  assert.ok(messages(result).includes('dpMinPercent: DP minimum harus lebih kecil dari DP maksimum.'));
  assert.equal(updateSimulationParameters.safeParse({ dpMinPercent: 10, dpMaxPercent: 90 }).success, true);
});

test('pesan error bahasa Indonesia untuk jenis issue zod lain', () => {
  const parse = (schema, value) => schema.safeParse(value, { errorMap: indonesianErrorMap }).error.issues[0].message;
  assert.match(parse(z.object({ aktif: z.boolean() }), { aktif: 'ya' }), /harus true atau false\.$/);
  assert.match(parse(z.object({ kode: z.string().regex(/^\d+$/) }), { kode: 'abc' }), /formatnya belum sesuai\.$/);
  assert.match(parse(z.object({ jumlah: z.number().multipleOf(5) }), { jumlah: 7 }), /harus kelipatan 5\.$/);
  assert.equal(parse(z.object({ a: z.string() }).strict(), { a: 'x', b: 1, c: 2 }), 'Isian tidak dikenal: b, c.');
  assert.ok(parse(z.object({ d: z.date().max(new Date(0)) }), { d: new Date() }).length > 0, 'jenis lain jatuh ke pesan bawaan');
});

test('masker log: field tak dikenal disisakan huruf pertama & terakhir', () => {
  const masked = maskValue('Rahasia', 'kolomlain');
  assert.equal(masked[0], 'R');
  assert.equal(masked.at(-1), 'a');
  assert.notEqual(masked, 'Rahasia');
});

test('tanggal kalender WIB dan skor DSR di zona antara nyaman dan batas', () => {
  assert.equal(formatCalendarDate('2026-12-14'), 'Senin, 14 Desember 2026');
  const base = { existingInstallment: 0, monthlyIncome: 10_000_000, dpPercentage: 30, employmentStatus: 'KARYAWAN_TETAP', employmentDurationMonths: 60, ageYears: 35, dsrLimitPercent: 40, ruleVersion: 'v1.0' };
  const comfortable = scoreApplication({ ...base, monthlyInstallment: 2_000_000 }); // DSR 20% <= 28%
  const between = scoreApplication({ ...base, monthlyInstallment: 3_400_000 }); // DSR 34%
  const over = scoreApplication({ ...base, monthlyInstallment: 4_500_000 }); // DSR 45% >= 40%
  assert.equal(comfortable.breakdown.dsr, WEIGHTS.dsr);
  assert.equal(over.breakdown.dsr, 0);
  // Turun linear dari bobot penuh (DSR 28%) ke 0 (DSR 40%): DSR 34% kira-kira separuh bobot.
  assert.ok(Math.abs(between.breakdown.dsr - WEIGHTS.dsr / 2) <= 1, String(between.breakdown.dsr));
  assert.ok(between.breakdown.dsr > 0 && between.breakdown.dsr < WEIGHTS.dsr);
});

test('invalid_type selain angka/boolean: "formatnya belum sesuai"', () => {
  const issue = z.object({ nama: z.string() }).safeParse({ nama: 12 }, { errorMap: indonesianErrorMap }).error.issues[0];
  assert.match(issue.message, /formatnya belum sesuai\.$/);
});
