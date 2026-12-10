import * as annuity from './annuity.js';
import { maxInstallmentWithinDsr } from './creditScoring.js';

/**
 * Saran default saat pengajuan ditolak (handoff §7.6, shared/finance.ts
 * rejectionSuggestions). Fungsi murni.
 *
 *   1. "Naikkan DP ke X% → cicilan ± Rp…/bln": X = DP yang dibutuhkan supaya
 *      cicilan masuk batas DSR, dibulatkan ke atas ke kelipatan 5%; hanya bila
 *      X <= dpMax dan lebih tinggi dari DP sekarang.
 *   2. "Pilih rumah ≤ Rp… dengan DP Y%": harga dibulatkan ke bawah ke juta.
 *   3. Saran umum tentang kelengkapan data.
 */
const rupiah = new Intl.NumberFormat('id-ID');
const GENERAL_TIP = 'Cantumkan semua cicilan berjalan dengan benar dan lampirkan dokumen yang jelas';

function rejectionSuggestions({ application, dsrLimitPercent, dpMaxPercent }) {
  const price = Number(application.propertyPriceSnapshot);
  const dp = Number(application.dpPercentage);
  const tenorMonths = Number(application.tenorMonths);
  const annualRatePercent = Number(application.interestRateSnapshot);

  const maxMonthly = maxInstallmentWithinDsr({
    monthlyIncome: Number(application.monthlyIncome),
    existingInstallment: Number(application.existingInstallment ?? 0),
    dsrLimitPercent,
  });
  const maxLoan = annuity.principalFromInstallment({
    installment: maxMonthly,
    annualRatePercent,
    tenorMonths,
  });

  const suggestions = [];

  if (maxLoan > 0 && price > 0) {
    const neededDp = Math.ceil(((1 - maxLoan / price) * 100) / 5) * 5;
    if (neededDp > dp && neededDp <= dpMaxPercent) {
      const { monthlyInstallment } = annuity.simulate({
        propertyPrice: price,
        dpPercentage: neededDp,
        tenorMonths,
        annualRatePercent,
      });
      suggestions.push(`Naikkan DP ke ${neededDp}% → cicilan ± Rp${rupiah.format(monthlyInstallment)}/bln`);
    }

    const maxPrice = Math.floor(annuity.priceFromLoanAmount({ loanAmount: maxLoan, dpPercentage: dp }) / 1_000_000) * 1_000_000;
    if (maxPrice > 0) {
      suggestions.push(`Pilih rumah ≤ Rp${rupiah.format(maxPrice)} dengan DP ${dp}%`);
    }
  }

  suggestions.push(GENERAL_TIP);
  return suggestions;
}

export { rejectionSuggestions };
