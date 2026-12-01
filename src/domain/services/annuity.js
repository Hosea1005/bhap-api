'use strict';

/**
 * Rumus anuitas. Fungsi murni, tanpa dependensi.
 *
 *     M = P * i / (1 - (1+i)^-n)
 *
 * P pokok pinjaman, n tenor dalam bulan, i bunga per bulan.
 *
 * i = interestRate / 1200, bukan / 12, karena interestRate disimpan sebagai
 * persen (7.25), bukan desimal (0.0725). Pembagi 1200 adalah tempat yang paling
 * sering salah di seluruh proyek ini, dan salahnya tidak kelihatan: hasilnya
 * tetap angka yang masuk akal, hanya seratus kali lipat.
 *
 * Pembulatan memakai Math.round ke rupiah penuh, sama dengan ROUND di
 * 02-seed.sql. Kalau keduanya membulatkan berbeda, aturan 2 di gry_cek_validasi
 * akan melaporkan barisnya sebagai bermasalah pada toleransi Rp1.
 */

/** @param {number} annualRatePercent misalnya 7.25 */
function monthlyRate(annualRatePercent) {
  return annualRatePercent / 1200;
}

/**
 * Cicilan bulanan dari pokok pinjaman.
 * @param {{principal: number, annualRatePercent: number, tenorMonths: number}} input
 * @returns {number} rupiah penuh
 */
function monthlyInstallment({ principal, annualRatePercent, tenorMonths }) {
  assertPositive(principal, 'principal');
  assertPositive(annualRatePercent, 'annualRatePercent');
  assertPositive(tenorMonths, 'tenorMonths');

  const i = monthlyRate(annualRatePercent);
  const raw = (principal * i) / (1 - Math.pow(1 + i, -tenorMonths));
  return Math.round(raw);
}

/**
 * Kebalikannya: pokok pinjaman maksimum dari cicilan yang sanggup dibayar.
 * @param {{installment: number, annualRatePercent: number, tenorMonths: number}} input
 * @returns {number} rupiah penuh
 */
function principalFromInstallment({ installment, annualRatePercent, tenorMonths }) {
  assertPositive(annualRatePercent, 'annualRatePercent');
  assertPositive(tenorMonths, 'tenorMonths');
  if (installment <= 0) return 0;

  const i = monthlyRate(annualRatePercent);
  const raw = (installment * (1 - Math.pow(1 + i, -tenorMonths))) / i;
  return Math.round(raw);
}

/**
 * Pokok pinjaman dari harga properti dan persentase DP.
 * Harus memakai rumus yang sama dengan aturan 1 di gry_cek_validasi.
 */
function loanAmountFromPrice({ propertyPrice, dpPercentage }) {
  assertPositive(propertyPrice, 'propertyPrice');
  return Math.round(propertyPrice * (1 - dpPercentage / 100));
}

/** Harga properti maksimum yang bisa dibeli dengan pokok pinjaman tertentu. */
function priceFromLoanAmount({ loanAmount, dpPercentage }) {
  const share = 1 - dpPercentage / 100;
  if (share <= 0) return 0;
  return Math.round(loanAmount / share);
}

/** Ringkasan total pembayaran selama tenor. */
function totals({ monthlyInstallment: installment, tenorMonths, principal }) {
  const totalPayment = installment * tenorMonths;
  return {
    totalPayment,
    totalInterest: totalPayment - principal,
  };
}

function assertPositive(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new TypeError(`${name} harus berupa angka lebih besar dari nol, diterima: ${value}`);
  }
}

module.exports = {
  monthlyRate,
  monthlyInstallment,
  principalFromInstallment,
  loanAmountFromPrice,
  priceFromLoanAmount,
  totals,
};
