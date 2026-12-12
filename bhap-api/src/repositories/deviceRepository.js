import BaseRepository from '../database/BaseRepository.js';
import { plain } from '../database/mapper.js';
import { Device } from '../database/models/index.js';
import { Op, now, literal } from '../database/sql.js';
import { PUSH_MAX_DEVICES, PUSH_TOKEN_MAX_AGE_DAYS } from '../constants.js';

function toDevice(row) {
  const r = plain(row);
  return {
    devicesId: r.devicesId,
    appUsersId: r.appUsersId,
    platform: r.platform,
    registeredAt: r.registeredAt,
  };
}

/** Token push perangkat (gry_devices, N5). */
class DeviceRepository {
  #db = new BaseRepository();

  /**
   * Daftar atau perbarui berdasarkan push_token. Token yang sudah ada dipindah
   * ke pengguna ini dan registered_at diperbarui.
   *
   * Update dulu, buat bila belum ada. Kalau dua pendaftaran token yang sama
   * berjalan bersamaan, yang kalah menabrak UNIQUE(push_token) lalu
   * mengulang sebagai update.
   */
  async upsert({ appUsersId, pushToken, platform }) {
    const moveToken = () =>
      Device.update(
        { appUsersId, platform, registeredAt: now(), updatedAt: now() },
        { where: { pushToken } }
      );

    await this.#db.run(async () => {
      const [updated] = await moveToken();
      if (updated > 0) return;
      try {
        await Device.create({ appUsersId, pushToken, platform });
      } catch (error) {
        if (error?.name !== 'SequelizeUniqueConstraintError') throw error;
        await moveToken();
      }
    });

    const row = await this.#db.run(() =>
      Device.findOne({
        attributes: ['devicesId', 'appUsersId', 'platform', 'registeredAt'],
        where: { pushToken },
        raw: true,
      })
    );
    return row ? toDevice(row) : null;
  }

  /**
   * N6 (logout). Hanya token milik pengguna ini; token orang lain atau yang
   * sudah tidak ada diabaikan. Mengembalikan jumlah baris terhapus.
   */
  async remove({ appUsersId, pushToken }) {
    return this.#db.run(() => Device.destroy({ where: { appUsersId, pushToken } }));
  }

  /**
   * Tujuan push untuk event outbox: perangkat yang didaftarkan ulang dalam
   * PUSH_TOKEN_MAX_AGE_DAYS hari terakhir, terbaru dulu. Token lama dianggap
   * mati (aplikasi dihapus / tidak pernah dibuka lagi).
   */
  async listPushTargets(appUsersId, tx) {
    const rows = await this.#db.run(() =>
      Device.findAll({
        attributes: ['pushToken', 'platform'],
        where: {
          appUsersId,
          registeredAt: { [Op.gte]: literal(`SYSTIMESTAMP - NUMTODSINTERVAL(${Number(PUSH_TOKEN_MAX_AGE_DAYS)}, 'DAY')`) },
        },
        order: [['registeredAt', 'DESC'], ['devicesId', 'DESC']],
        limit: PUSH_MAX_DEVICES,
        raw: true,
        ...BaseRepository.options(tx),
      })
    );
    return rows.map((row) => ({ pushToken: row.pushToken, platform: row.platform }));
  }
}

export default DeviceRepository;
