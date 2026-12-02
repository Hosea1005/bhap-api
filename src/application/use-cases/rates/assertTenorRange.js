'use strict';

const { BusinessRuleError } = require('../../../domain/errors');

function assertTenorRange(min, max) {
  if (Number(max) < Number(min)) {
    throw new BusinessRuleError(
      'Tenor maksimum tidak boleh lebih kecil dari tenor minimum.',
      { minTenorMonths: min, maxTenorMonths: max }
    );
  }
}

module.exports = { assertTenorRange };
