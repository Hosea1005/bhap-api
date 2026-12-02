'use strict';

const BaseRepository = require('../../database/oracle/BaseRepository');
const {
  toCamel,
  outNumber,
  paginationClause,
  paginationBinds,
} = require('../../database/oracle/mapper');
const { SimulationRepository } = require('../../../domain/repositories');

const COLUMNS = `
  simulations_id, app_users_id, properties_id, rates_id, simulation_type,
  property_price, dp_percentage, interest_rate_snapshot, tenor_months,
  monthly_income, existing_installment, monthly_installment,
  max_affordable_price, created_at`;

/**
 * Simulasi yang disimpan.
 *
 * Perhitungan tanpa login tidak melewati repository ini sama sekali -- dua
 * endpoint simulasi publik hanya menghitung dan tidak menyentuh database, jadi
 * kalkulator di halaman depan tidak menulis satu baris pun dari pengunjung
 * anonim.
 *
 * app_users_id nullable di DDL karena simulasi memang boleh dilakukan sebelum
 * login. Baris dengan app_users_id NULL tidak pernah bisa diambil lewat
 * listByUser; begitu dibuat tanpa login, baris itu hanya menjadi bahan
 * statistik.
 */
class OracleSimulationRepository extends SimulationRepository {
  #db = new BaseRepository();

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit: untuk create
   * hasilnya null, untuk update hasilnya baris lama.
   */
  async findById(id, tx) {
    const result = await this.#db.read(
      `SELECT ${COLUMNS} FROM gry_simulations WHERE simulations_id = :id`,
      { id },
      tx
    );
    return BaseRepository.first(result, toCamel);
  }

  async create(data, tx) {
    const result = await this.#db.write(
      `INSERT INTO gry_simulations
         (app_users_id, properties_id, rates_id, simulation_type,
          property_price, dp_percentage, interest_rate_snapshot, tenor_months,
          monthly_income, existing_installment, monthly_installment,
          max_affordable_price)
       VALUES
         (:appUsersId, :propertiesId, :ratesId, :simulationType,
          :propertyPrice, :dpPercentage, :interestRateSnapshot, :tenorMonths,
          :monthlyIncome, :existingInstallment, :monthlyInstallment,
          :maxAffordablePrice)
       RETURNING simulations_id INTO :id`,
      {
        appUsersId: data.appUsersId ?? null,
        propertiesId: data.propertiesId ?? null,
        ratesId: data.ratesId,
        simulationType: data.simulationType,
        propertyPrice: data.propertyPrice ?? null,
        dpPercentage: data.dpPercentage ?? null,
        // Diambil dari gry_rates saat penyimpanan, tidak pernah dari body.
        interestRateSnapshot: data.interestRateSnapshot,
        tenorMonths: data.tenorMonths ?? null,
        monthlyIncome: data.monthlyIncome ?? null,
        existingInstallment: data.existingInstallment ?? null,
        monthlyInstallment: data.monthlyInstallment ?? null,
        maxAffordablePrice: data.maxAffordablePrice ?? null,
        id: outNumber(),
      },
      tx
    );
    return this.findById(result.outBinds.id[0], tx);
  }

  async listByUser(appUsersId, { simulationType, relatedPropertiesId }, page) {
    const where = ['s.app_users_id = :appUsersId'];
    const binds = { appUsersId };

    if (simulationType) {
      where.push('s.simulation_type = :simulationType');
      binds.simulationType = simulationType;
    }

    if (relatedPropertiesId) {
      where.push('(s.properties_id = :relatedPropertiesId OR s.properties_id IS NULL)');
      binds.relatedPropertiesId = relatedPropertiesId;
    }

    const clause = where.join(' AND ');

    const total = await this.#db.read(
      `SELECT COUNT(*) AS total FROM gry_simulations s WHERE ${clause}`,
      binds
    );

    const rows = await this.#db.read(
      `SELECT s.simulations_id, s.properties_id, s.rates_id, s.simulation_type,
              s.property_price, s.dp_percentage, s.interest_rate_snapshot,
              s.tenor_months, s.monthly_income, s.existing_installment,
              s.monthly_installment, s.max_affordable_price, s.created_at,
              p.name AS property_name
         FROM gry_simulations s
         LEFT JOIN gry_properties p ON p.properties_id = s.properties_id
        WHERE ${clause}
        ORDER BY s.created_at DESC, s.simulations_id DESC
        ${paginationClause()}`,
      { ...binds, ...paginationBinds(page) }
    );

    return {
      items: BaseRepository.all(rows, toCamel),
      total: Number(toCamel(total.rows[0]).total),
    };
  }

  /**
   * Penghapusan dibatasi pemiliknya lewat klausa WHERE, bukan lewat pemeriksaan
   * terpisah sesudah membaca barisnya. Dua langkah terpisah membuka celah
   * antara membaca dan menghapus; satu perintah menutupnya.
   */
  async remove(id, appUsersId, tx) {
    const result = await this.#db.write(
      `DELETE FROM gry_simulations
        WHERE simulations_id = :id AND app_users_id = :appUsersId`,
      { id, appUsersId },
      tx
    );
    return result.rowsAffected ?? 0;
  }
}

module.exports = OracleSimulationRepository;
