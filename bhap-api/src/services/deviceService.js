/** N5. Pendaftaran token push perangkat nasabah. */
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
}

export default DeviceService;
