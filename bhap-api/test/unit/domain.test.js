import test from 'node:test';
import assert from 'node:assert/strict';

import * as annuity from '../../src/rules/annuity.js';
import * as statusMachine from '../../src/rules/statusMachine.js';
import {
  scoreApplication,
  maxInstallmentWithinDsr,
  debtServiceRatio,
} from '../../src/rules/creditScoring.js';
import Application from '../../src/models/Application.js';

/**
 * Test lapisan domain.
 *
 * Berjalan dengan `npm test` tanpa database dan tanpa satu pun paket npm:
 * seluruh berkas yang diuji di sini memang tidak punya dependensi luar. Itu
 * bukan kebetulan, melainkan hasil dari aturan dependensi -- dan test ini
 * yang membuktikannya masih berlaku.
 */

// Enam pengajuan di 02-seed.sql, apa adanya. Kalau angka di sini dan di SQL
// berbeda walau satu rupiah, aturan 2 di gry_cek_validasi akan melaporkan
// barisnya sebagai bermasalah pada toleransi Rp1.
const SEED_APPLICATIONS = [
  { no: 'SIM-KPR-00001', price: 450_000_000, dp: 20, tenor: 180, rate: 7.25, loan: 360_000_000, installment: 3_286_306 },
  { no: 'SIM-KPR-00002', price: 625_000_000, dp: 15, tenor: 240, rate: 9.50, loan: 531_250_000, installment: 4_951_947 },
  { no: 'SIM-KPR-00003', price: 625_000_000, dp: 10, tenor: 180, rate: 9.50, loan: 562_500_000, installment: 5_873_764 },
  { no: 'SIM-KPR-00004', price: 780_000_000, dp: 25, tenor: 240, rate: 7.25, loan: 585_000_000, installment: 4_623_700 },
  { no: 'SIM-KPR-00005', price: 1_250_000_000, dp: 30, tenor: 240, rate: 9.50, loan: 875_000_000, installment: 8_156_148 },
  { no: 'SIM-KPR-00006', price: 780_000_000, dp: 20, tenor: 180, rate: 7.25, loan: 624_000_000, installment: 5_696_264 },
];

test('anuitas menghasilkan angka yang sama dengan 02-seed.sql', () => {
  for (const row of SEED_APPLICATIONS) {
    const loan = annuity.loanAmountFromPrice({
      propertyPrice: row.price,
      dpPercentage: row.dp,
    });
    assert.equal(loan, row.loan, `${row.no}: pokok pinjaman`);

    const installment = annuity.monthlyInstallment({
      principal: loan,
      annualRatePercent: row.rate,
      tenorMonths: row.tenor,
    });
    assert.ok(
      Math.abs(installment - row.installment) <= 1,
      `${row.no}: cicilan ${installment}, seed ${row.installment}`
    );
  }
});

test('bunga bulanan memakai pembagi 1200, bukan 12', () => {
  // Salah pembagi di sini tidak kelihatan: hasilnya tetap angka yang masuk
  // akal, hanya seratus kali lipat.
  assert.ok(Math.abs(annuity.monthlyRate(7.25) - 0.00604166) < 1e-6);
  assert.notEqual(annuity.monthlyRate(7.25), 7.25 / 12);
});

test('pokok pinjaman bisa dihitung balik dari cicilan', () => {
  const principal = annuity.principalFromInstallment({
    installment: 3_286_306,
    annualRatePercent: 7.25,
    tenorMonths: 180,
  });
  // Toleransi Rp50: pembulatan cicilan ke rupiah penuh menghilangkan presisi
  // yang tidak bisa dikembalikan.
  assert.ok(Math.abs(principal - 360_000_000) <= 50, `dapat ${principal}`);
});

test('masukan nol atau negatif ditolak, bukan menghasilkan NaN', () => {
  assert.throws(() =>
    annuity.monthlyInstallment({ principal: 0, annualRatePercent: 7.25, tenorMonths: 180 })
  );
  assert.throws(() =>
    annuity.monthlyInstallment({ principal: 1e8, annualRatePercent: 0, tenorMonths: 180 })
  );
});

test('status machine hanya mengizinkan transisi yang sah', () => {
  assert.ok(statusMachine.canTransition('SUBMITTED', 'DOCUMENT_VERIFICATION'));
  // Analis merekomendasikan, pemutus memutus (dokumen 35 §1).
  assert.equal(statusMachine.canTransition('UNDER_REVIEW', 'APPROVED'), false);
  assert.ok(statusMachine.canTransition('UNDER_REVIEW', 'PENDING_APPROVAL'));
  assert.ok(statusMachine.canTransition('PENDING_APPROVAL', 'APPROVED'));
  assert.ok(statusMachine.canTransition('PENDING_APPROVAL', 'UNDER_REVIEW'));
  assert.ok(statusMachine.canTransition('PENDING_APPROVAL', 'REJECTED'));
  assert.equal(statusMachine.canTransition('PENDING_APPROVAL', 'DOCUMENT_REVISION'), false);
  assert.ok(statusMachine.canTransition('APPROVED', 'AKAD_SCHEDULED'));
  assert.ok(statusMachine.canTransition('AKAD_SCHEDULED', 'COMPLETED'));
  assert.equal(statusMachine.canTransition('APPROVED', 'COMPLETED'), false);
  assert.ok(statusMachine.canTransition('UNDER_REVIEW', 'REJECTED'));
  // Jalur mundur lewat DOCUMENT_REVISION, lalu kembali ke verifikasi.
  assert.ok(statusMachine.canTransition('UNDER_REVIEW', 'DOCUMENT_REVISION'));
  assert.ok(statusMachine.canTransition('DOCUMENT_VERIFICATION', 'DOCUMENT_REVISION'));
  assert.ok(statusMachine.canTransition('DOCUMENT_REVISION', 'DOCUMENT_VERIFICATION'));
  assert.equal(statusMachine.canTransition('UNDER_REVIEW', 'DOCUMENT_VERIFICATION'), false);

  assert.equal(statusMachine.canTransition('SUBMITTED', 'APPROVED'), false);
  assert.equal(statusMachine.canTransition('CREDIT_SCORING', 'APPROVED'), false);
  assert.equal(statusMachine.canTransition('APPROVED', 'REJECTED'), false);

  assert.equal(statusMachine.canTransition('AKAD_SCHEDULED', 'REJECTED'), false);
  assert.equal(statusMachine.isFinal('APPROVED'), false);
  assert.ok(statusMachine.isFinal('COMPLETED'));
  assert.ok(statusMachine.isFinal('REJECTED'));
  for (const status of ['APPROVED', 'AKAD_SCHEDULED', 'COMPLETED', 'REJECTED']) {
    assert.ok(statusMachine.isDecided(status), status);
  }
  assert.equal(statusMachine.isDecided('PENDING_APPROVAL'), false);
  // Nasabah tidak melihat tahap pemutus.
  assert.equal(statusMachine.statusForApplicant('PENDING_APPROVAL'), 'UNDER_REVIEW');
});

test('decided_at wajib untuk kelompok disetujui dan REJECTED; dipertahankan sampai akad selesai', () => {
  for (const status of ['AKAD_SCHEDULED', 'COMPLETED']) assert.ok(statusMachine.requiresDecidedAt(status), status);
  assert.equal(statusMachine.requiresDecidedAt('PENDING_APPROVAL'), false);
  assert.equal(statusMachine.decidedAtChange('UNDER_REVIEW', 'PENDING_APPROVAL'), 'clear');
  assert.equal(statusMachine.decidedAtChange('PENDING_APPROVAL', 'APPROVED'), 'set');
  assert.equal(statusMachine.decidedAtChange('APPROVED', 'AKAD_SCHEDULED'), 'keep');
  assert.equal(statusMachine.decidedAtChange('AKAD_SCHEDULED', 'COMPLETED'), 'keep');
  assert.equal(statusMachine.statusForAction('APPROVE'), 'PENDING_APPROVAL');
  assert.equal(statusMachine.statusForAction('APPROVE', 'APPROVER'), 'APPROVED');
  assert.equal(statusMachine.statusForAction('REQUEST_REVISION', 'APPROVER'), 'UNDER_REVIEW');
});

test('decided_at hanya diwajibkan untuk APPROVED dan REJECTED', () => {
  // Selaras dengan ck_gry_applications_decided. REQUEST_REVISION memindahkan
  // status ke DOCUMENT_REVISION, jadi decided_at tetap kosong.
  assert.ok(statusMachine.requiresDecidedAt('APPROVED'));
  assert.ok(statusMachine.requiresDecidedAt('REJECTED'));
  assert.equal(statusMachine.requiresDecidedAt('DOCUMENT_VERIFICATION'), false);
  assert.equal(
    statusMachine.statusForAction('REQUEST_REVISION'),
    'DOCUMENT_REVISION'
  );
});

test('skor selalu berada di rentang ck_gry_scores_range', () => {
  const extremes = [
    { monthlyInstallment: 100_000, existingInstallment: 0, monthlyIncome: 100_000_000, dpPercentage: 90, employmentStatus: 'KARYAWAN_TETAP', employmentDurationMonths: 240, ageYears: 35 },
    { monthlyInstallment: 9_000_000, existingInstallment: 2_000_000, monthlyIncome: 10_000_000, dpPercentage: 10, employmentStatus: 'KARYAWAN_KONTRAK', employmentDurationMonths: 1, ageYears: 65 },
  ];
  for (const input of extremes) {
    const result = scoreApplication({ ...input, dsrLimitPercent: 35, ruleVersion: 'v1.0' });
    assert.ok(result.score >= 0 && result.score <= 100, `skor ${result.score}`);
    assert.ok(['LOW', 'MEDIUM', 'HIGH'].includes(result.riskTier));
  }
});

test('DSR di atas batas menahan tier di HIGH walau komponen lain penuh', () => {
  const result = scoreApplication({
    monthlyInstallment: 6_000_000,
    existingInstallment: 0,
    monthlyIncome: 12_000_000, // DSR 50%, jauh di atas batas 35%
    dpPercentage: 30,
    employmentStatus: 'KARYAWAN_TETAP',
    employmentDurationMonths: 120,
    ageYears: 35,
    dsrLimitPercent: 35,
    ruleVersion: 'v1.0',
  });
  // Tanpa penahan ini, empat komponen lain yang penuh masih bisa mengangkatnya
  // ke MEDIUM -- padahal cek kemampuan sudah menyatakan pemohon tidak sanggup.
  assert.equal(result.riskTier, 'HIGH');
  assert.equal(result.breakdown.overDsrLimit, true);
});

test('cek kemampuan tidak pernah menghasilkan angka negatif', () => {
  // Cicilan lain sudah melampaui batas DSR. Angka negatif akan tampil sebagai
  // harga rumah minus di antarmuka.
  const max = maxInstallmentWithinDsr({
    monthlyIncome: 5_000_000,
    existingInstallment: 4_000_000,
    dsrLimitPercent: 35,
  });
  assert.equal(max, 0);
  assert.equal(annuity.priceFromLoanAmount({ loanAmount: 0, dpPercentage: 20 }), 0);
});

test('batas DSR yang sama dipakai cek kemampuan dan scoring', () => {
  const dsrLimitPercent = 35;
  const monthlyIncome = 12_000_000;

  const maxInstallment = maxInstallmentWithinDsr({
    monthlyIncome,
    existingInstallment: 0,
    dsrLimitPercent,
  });

  // Pemohon yang dinyatakan mampu pada cicilan maksimum tidak boleh langsung
  // ditahan di HIGH oleh scoring. Kalau test ini gagal, dua angka batas sudah
  // terpisah lagi.
  const ratio = debtServiceRatio({
    monthlyInstallment: maxInstallment,
    existingInstallment: 0,
    monthlyIncome,
  });
  assert.ok(ratio <= dsrLimitPercent + 0.01, `DSR ${ratio} melebihi batas`);
});

test('usia dihitung penuh, bukan selisih tahun', () => {
  const reference = new Date('2026-03-01T00:00:00Z');
  // Ulang tahun belum lewat di tanggal acuan.
  assert.equal(Application.ageYears('2000-06-15', reference), 25);
  // Ulang tahun sudah lewat.
  assert.equal(Application.ageYears('2000-01-15', reference), 26);
  // Tepat di hari ulang tahun.
  assert.equal(Application.ageYears('2000-03-01', reference), 26);
});

test('pengajuan orang lain tampil sebagai tidak ditemukan bagi nasabah', () => {
  const application = new Application({
    applicationsId: 1,
    appUsersId: 7,
    status: 'SUBMITTED',
    birthDate: '1992-03-14',
  });

  const nasabahLain = { appUsersId: 9, canSeeAllApplications: () => false };
  const staf = { appUsersId: 2, canSeeAllApplications: () => true };
  const pemilik = { appUsersId: 7, canSeeAllApplications: () => false };

  // NotFound, bukan Forbidden: 403 akan memberi tahu bahwa pengajuan dengan
  // id itu ada, sehingga id berurutan bisa ditelusuri.
  assert.throws(() => application.assertVisibleTo(nasabahLain), { code: 'NOT_FOUND' });
  assert.doesNotThrow(() => application.assertVisibleTo(staf));
  assert.doesNotThrow(() => application.assertVisibleTo(pemilik));
});
