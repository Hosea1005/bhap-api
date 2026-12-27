import BaseRepository from '../database/BaseRepository.js';
import { plain } from '../database/mapper.js';
import { AkadSchedule, AppUser, Branch } from '../database/models/index.js';
import { Op, now } from '../database/sql.js';
import pii from '../database/pii.js';

const ATTRIBUTES = [
  'akadSchedulesId', 'applicationsId', 'scheduledAt', 'branchesId', 'notaryName',
  'notes', 'status', 'reason', 'createdBy', 'createdAt',
];

function toSchedule(row) {
  const { branch, creator, ...r } = plain(row);
  return {
    akadSchedulesId: r.akadSchedulesId,
    applicationsId: r.applicationsId,
    scheduledAt: r.scheduledAt,
    branch: branch?.branchesId
      ? {
          branchesId: branch.branchesId,
          name: branch.name,
          address: branch.address,
          city: branch.city,
          latitude: branch.latitude ?? null,
          longitude: branch.longitude ?? null,
        }
      : { branchesId: r.branchesId, name: null, address: null, city: null, latitude: null, longitude: null },
    notaryName: r.notaryName,
    notes: r.notes,
    status: r.status,
    createdAt: r.createdAt,
    reason: r.reason ?? null,
    createdBy: r.createdBy,
    createdByName: pii().decrypt(creator?.name ?? null),
  };
}

/** gry_akad_schedules (sql/20). Satu baris per jadwal; hanya satu ACTIVE per pengajuan. */
class AkadScheduleRepository {
  #db = new BaseRepository();

  /** Semua jadwal pengajuan, terbaru dulu. */
  async listByApplication(applicationsId, tx) {
    const rows = await this.#db.run(() =>
      AkadSchedule.findAll({
        attributes: ATTRIBUTES,
        include: [
          { model: Branch, as: 'branch', attributes: ['branchesId', 'name', 'address', 'city', 'latitude', 'longitude'], required: false },
          { model: AppUser, as: 'creator', attributes: ['name'], required: false },
        ],
        where: { applicationsId },
        order: [['createdAt', 'DESC'], ['akadSchedulesId', 'DESC']],
        raw: true,
        nest: true,
        ...BaseRepository.options(tx),
      })
    );
    return rows.map(toSchedule);
  }

  async findById(akadSchedulesId, tx) {
    const row = await this.#db.run(() =>
      AkadSchedule.findByPk(akadSchedulesId, {
        attributes: ATTRIBUTES,
        include: [
          { model: Branch, as: 'branch', attributes: ['branchesId', 'name', 'address', 'city', 'latitude', 'longitude'], required: false },
          { model: AppUser, as: 'creator', attributes: ['name'], required: false },
        ],
        raw: true,
        nest: true,
        ...BaseRepository.options(tx),
      })
    );
    return row ? toSchedule(row) : null;
  }

  /** @returns {Promise<number>} id jadwal baru */
  async create({ applicationsId, scheduledAt, branchesId, notaryName, notes, reason, createdBy }, tx) {
    const created = await this.#db.run(() =>
      AkadSchedule.create(
        {
          applicationsId,
          scheduledAt: new Date(scheduledAt),
          branchesId,
          notaryName,
          notes,
          status: 'ACTIVE',
          reason: reason ?? null,
          createdBy,
        },
        BaseRepository.options(tx)
      )
    );
    return created.akadSchedulesId;
  }

  /**
   * UPDATE bersyarat ACTIVE -> status baru. Mengunci baris jadwal: dua
   * petugas yang mengubah jadwal bersamaan, hanya satu yang mendapat 1 baris.
   * @returns {Promise<number>} baris terpengaruh
   */
  async closeActive(akadSchedulesId, status, tx) {
    const [affected] = await this.#db.run(() =>
      AkadSchedule.update(
        { status, updatedAt: now() },
        { where: { akadSchedulesId, status: 'ACTIVE' }, ...BaseRepository.options(tx) }
      )
    );
    return affected;
  }

  /**
   * Waktu akad yang berlaku (ACTIVE atau DONE) per pengajuan, untuk kolom
   * akadScheduledAt di daftar I2.
   * @returns {Promise<Map<number, Date>>}
   */
  async currentTimes(applicationIds) {
    if (!applicationIds.length) return new Map();
    const rows = await this.#db.run(() =>
      AkadSchedule.findAll({
        attributes: ['applicationsId', 'scheduledAt'],
        where: { applicationsId: { [Op.in]: applicationIds }, status: { [Op.in]: ['ACTIVE', 'DONE'] } },
        raw: true,
      })
    );
    return new Map(rows.map((row) => [Number(row.applicationsId), row.scheduledAt]));
  }
}

export default AkadScheduleRepository;
