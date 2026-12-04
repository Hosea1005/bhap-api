import { BusinessRuleError } from '../../errors/index.js';

function assertTenorRange(min, max) {
  if (Number(max) < Number(min)) {
    throw new BusinessRuleError(
      'Tenor maksimum tidak boleh lebih kecil dari tenor minimum.',
      { minTenorMonths: min, maxTenorMonths: max }
    );
  }
}

export { assertTenorRange };
