import BaseRepository from '../database/BaseRepository.js';
import { plain, pageOptions } from '../database/mapper.js';
import { Property, Simulation } from '../database/models/index.js';
import { Op } from '../database/sql.js';
import pii from '../database/pii.js';

const ATTRIBUTES = [
  'simulationsId', 'appUsersId', 'propertiesId', 'ratesId', 'simulationType',
  'propertyPrice', 'dpPercentage', 'interestRateSnapshot', 'tenorMonths',
  'monthlyIncome', 'existingInstallment', 'monthlyInstallment',
  'maxAffordablePrice', 'createdAt',
];

// Daftar milik pengguna: tanpa appUsersId (sudah pasti pemanggil).
const LIST_ATTRIBUTES = ATTRIBUTES.filter((name) => name !== 'appUsersId');

/** Penghasilan dan cicilan berjalan tersimpan terenkripsi (scripts/encrypt-pii.js). */
function toSimulation(row) {
  const { property, ...r } = plain(row);
  const out = {
    ...r,
    monthlyIncome: pii().decryptNumber(r.monthlyIncome ?? null),
    existingInstallment: pii().decryptNumber(r.existingInstallment ?? null),
  };
  if (property !== undefined) out.propertyName = property?.name ?? null;
  return out;
}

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
class SimulationRepository {
  #db = new BaseRepository();

  /**
   * tx diteruskan ke pembacaan ulang. Tanpa itu, pembacaan memakai koneksi
   * lain dan tidak melihat perubahan yang belum di-commit: untuk create
   * hasilnya null, untuk update hasilnya baris lama.
   */
  async findById(id, tx) {
    const row = await this.#db.run(() =>
      Simulation.findByPk(id, { attributes: ATTRIBUTES, raw: true, ...BaseRepository.options(tx) })
    );
    return row ? toSimulation(row) : null;
  }

  async create(data, tx) {
    const created = await this.#db.run(() =>
      Simulation.create(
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
          monthlyIncome: pii().encrypt(data.monthlyIncome ?? null),
          existingInstallment: pii().encrypt(data.existingInstallment ?? null),
          monthlyInstallment: data.monthlyInstallment ?? null,
          maxAffordablePrice: data.maxAffordablePrice ?? null,
        },
        BaseRepository.options(tx)
      )
    );
    return this.findById(created.simulationsId, tx);
  }

  async listByUser(appUsersId, { simulationType, relatedPropertiesId }, page) {
    const where = { appUsersId };
    if (simulationType) where.simulationType = simulationType;
    if (relatedPropertiesId) {
      where[Op.or] = [{ propertiesId: relatedPropertiesId }, { propertiesId: null }];
    }

    const total = await this.#db.run(() => Simulation.count({ where }));
    const rows = await this.#db.run(() =>
      Simulation.findAll({
        attributes: LIST_ATTRIBUTES,
        include: [{ model: Property, as: 'property', attributes: ['name'], required: false }],
        where,
        order: [['createdAt', 'DESC'], ['simulationsId', 'DESC']],
        ...pageOptions(page),
        raw: true,
        nest: true,
      })
    );

    return { items: rows.map(toSimulation), total };
  }

  /**
   * Penghapusan dibatasi pemiliknya lewat klausa WHERE, bukan lewat pemeriksaan
   * terpisah sesudah membaca barisnya. Dua langkah terpisah membuka celah
   * antara membaca dan menghapus; satu perintah menutupnya.
   */
  async remove(id, appUsersId, tx) {
    return this.#db.run(() =>
      Simulation.destroy({ where: { simulationsId: id, appUsersId }, ...BaseRepository.options(tx) })
    );
  }
}

export default SimulationRepository;
