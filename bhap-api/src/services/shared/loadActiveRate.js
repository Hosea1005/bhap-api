import { NotFoundError, BusinessRuleError } from '../../errors/index.js';
import { wibDatePlusDays } from './views.js';

/**
 * Produk bunga harus aktif, dan tenornya harus masuk rentang produk itu --
 * bukan sekadar 12 sampai 360. Produk fixed 5 tahun dengan tenor maksimum 240
 * bulan tidak boleh disimulasikan untuk 300 bulan.
 */
async function loadActiveRate(rates, ratesId, tenorMonths) {
  const rate = await rates.findById(ratesId);
  if (!rate) throw new NotFoundError('Produk bunga tidak ditemukan.');

  if (!rate.isActive) {
    throw new BusinessRuleError('Produk bunga tersebut sudah tidak ditawarkan.');
  }

  // effective_date (tanggal WIB) belum tiba: produk terjadwal, belum ditawarkan.
  if (!isEffective(rate)) {
    throw new BusinessRuleError(`Produk bunga ${rate.rateName} baru berlaku mulai ${rate.effectiveDate}.`, {
      effectiveDate: rate.effectiveDate,
    });
  }

  if (tenorMonths < rate.minTenorMonths || tenorMonths > rate.maxTenorMonths) {
    throw new BusinessRuleError(
      `Tenor untuk produk ${rate.rateName} harus antara ${rate.minTenorMonths} dan ${rate.maxTenorMonths} bulan.`,
      { minTenorMonths: rate.minTenorMonths, maxTenorMonths: rate.maxTenorMonths }
    );
  }

  return rate;
}

/** effective_date kosong atau sudah tiba (dibandingkan dengan tanggal hari ini di WIB). */
function isEffective(rate, now = new Date()) {
  return !rate.effectiveDate || rate.effectiveDate <= wibDatePlusDays(0, now);
}

export { loadActiveRate, isEffective };
