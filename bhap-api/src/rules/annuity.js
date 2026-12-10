/**
 * Rumus anuitas (handoff §7.1 dan §7.3). Fungsi murni, tanpa dependensi.
 *
 *     M = P * i / (1 - (1+i)^-n)
 *
 * P pokok pinjaman, n tenor dalam bulan, i bunga per bulan.
 *
 * i = interestRate / 1200, bukan / 12, karena interestRate disimpan sebagai
 * persen (7.25), bukan desimal (0.0725). Salahnya tidak kelihatan: hasilnya
 * tetap angka yang masuk akal, hanya seratus kali lipat.
 *
 * Pembulatan harus sama persis dengan shared/finance.ts di frontend, karena
 * web dan mobile menampilkan pratinjau dari rumus yang sama:
 *   - DP dibulatkan (round), pokok = harga - DP
 *   - cicilan dibulatkan (round) ke rupiah penuh
 *   - batas aman (cek kemampuan) dibulatkan ke bawah (floor), supaya angka
 *     "maksimal" tidak pernah melewati batas yang sebenarnya.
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
 * Dibulatkan ke bawah (§7.3 langkah 3).
 */
function principalFromInstallment({ installment, annualRatePercent, tenorMonths }) {
  assertPositive(annualRatePercent, 'annualRatePercent');
  assertPositive(tenorMonths, 'tenorMonths');
  if (installment <= 0) return 0;

  const i = monthlyRate(annualRatePercent);
  const raw = (installment * (1 - Math.pow(1 + i, -tenorMonths))) / i;
  return Math.floor(raw);
}

/** Uang muka dalam rupiah: round(harga x dp / 100). */
function dpAmountFromPrice({ propertyPrice, dpPercentage }) {
  assertPositive(propertyPrice, 'propertyPrice');
  return Math.round((propertyPrice * dpPercentage) / 100);
}

/**
 * Pokok pinjaman = harga - DP (§7.1). Harus memakai rumus yang sama dengan
 * aturan 1 di gry_cek_validasi.
 */
function loanAmountFromPrice({ propertyPrice, dpPercentage }) {
  return propertyPrice - dpAmountFromPrice({ propertyPrice, dpPercentage });
}

/** Harga properti maksimum dari pokok pinjaman. Dibulatkan ke bawah (§7.3 langkah 4). */
function priceFromLoanAmount({ loanAmount, dpPercentage }) {
  const share = 1 - dpPercentage / 100;
  if (share <= 0 || loanAmount <= 0) return 0;
  return Math.floor(loanAmount / share);
}

/** Ringkasan total pembayaran selama tenor. */
function totals({ monthlyInstallment: installment, tenorMonths, principal }) {
  const totalPayment = installment * tenorMonths;
  return {
    totalPayment,
    totalInterest: totalPayment - principal,
  };
}

/**
 * Seluruh angka simulasi cicilan sekaligus (H1, I1, F1 monthlyInstallmentFrom).
 * @returns {{dpAmount:number, loanAmount:number, monthlyInstallment:number,
 *            totalPayment:number, totalInterest:number}}
 */
function simulate({ propertyPrice, dpPercentage, tenorMonths, annualRatePercent }) {
  const dpAmount = dpAmountFromPrice({ propertyPrice, dpPercentage });
  const loanAmount = propertyPrice - dpAmount;
  const installment = monthlyInstallment({ principal: loanAmount, annualRatePercent, tenorMonths });
  return {
    dpAmount,
    loanAmount,
    monthlyInstallment: installment,
    ...totals({ monthlyInstallment: installment, tenorMonths, principal: loanAmount }),
  };
}

function assertPositive(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new TypeError(`${name} harus berupa angka lebih besar dari nol, diterima: ${value}`);
  }
}

export {
  monthlyRate,
  monthlyInstallment,
  principalFromInstallment,
  dpAmountFromPrice,
  loanAmountFromPrice,
  priceFromLoanAmount,
  totals,
  simulate,
};
