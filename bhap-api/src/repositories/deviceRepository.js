import BaseRepository from '../database/BaseRepository.js';
import { toCamel } from '../database/mapper.js';

function toDevice(row) {
  const r = toCamel(row);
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
   */
  async upsert({ appUsersId, pushToken, platform }) {
    await this.#db.write(
      `MERGE INTO gry_devices d
       USING (SELECT :pushToken AS push_token FROM dual) s
          ON (d.push_token = s.push_token)
        WHEN MATCHED THEN UPDATE
             SET d.app_users_id = :appUsersId, d.platform = :platform,
                 d.registered_at = SYSTIMESTAMP, d.updated_at = SYSTIMESTAMP
        WHEN NOT MATCHED THEN INSERT (app_users_id, push_token, platform)
             VALUES (:appUsersId, :pushToken, :platform)`,
      { appUsersId, pushToken, platform }
    );
    const result = await this.#db.read(
      `SELECT devices_id, app_users_id, platform, registered_at
         FROM gry_devices WHERE push_token = :pushToken`,
      { pushToken }
    );
    return BaseRepository.first(result, toDevice);
  }
}

export default DeviceRepository;
