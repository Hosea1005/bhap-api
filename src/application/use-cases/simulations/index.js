'use strict';

/**
 * Dua arah perhitungan dari rumus yang sama.
 *
 * Simulasi cicilan menjawab "rumah seharga ini, cicilannya berapa".
 * Cek kemampuan menjawab "penghasilan saya sebesar ini, saya mampu rumah berapa".
 *
 * Keduanya tidak menyentuh database. Yang menyimpan adalah use case terpisah,
 * sehingga kalkulator di halaman depan tidak menulis satu baris pun dari
 * pengunjung anonim.
 */

const CalculateInstallment = require('./CalculateInstallment');
const CalculateAffordability = require('./CalculateAffordability');
const SaveSimulation = require('./SaveSimulation');
const ListMySimulations = require('./ListMySimulations');
const DeleteMySimulation = require('./DeleteMySimulation');

module.exports = {
  CalculateInstallment,
  CalculateAffordability,
  SaveSimulation,
  ListMySimulations,
  DeleteMySimulation,
};
