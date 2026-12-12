/** N5/N6. Pendaftaran dan penghapusan token push perangkat nasabah. */
class DeviceService {
  /**
   * @param {{ devices: import('../repositories/deviceRepository.js').default }} deps
   */
  constructor({ devices }) {
    this.devices = devices;
  }

  async registerDevice({ actor, pushToken, platform }) {
    const device = await this.devices.upsert({ appUsersId: actor.appUsersId, pushToken, platform });
    return {
      devicesId: device.devicesId,
      platform: device.platform,
      registeredAt: device.registeredAt,
    };
  }

  /**
   * N6, dipanggil aplikasi saat logout. Idempoten: token yang sudah tidak
   * ada atau milik orang lain tetap dijawab 204 tanpa mengubah apa pun,
   * jadi klien tidak bisa memakai endpoint ini untuk menebak token.
   */
  async unregisterDevice({ actor, pushToken }) {
    await this.devices.remove({ appUsersId: actor.appUsersId, pushToken });
  }
}

export default DeviceService;
