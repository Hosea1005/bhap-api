import { created, noContent } from '../presenters/response.js';

/**
 * @param {{ deviceService: import('../services/deviceService.js').default }} services
 */
function createDeviceController({ deviceService }) {
  return {
    async registerDevice(req, res) {
      const device = await deviceService.registerDevice({
        actor: req.user,
        pushToken: req.body.pushToken,
        platform: req.body.platform,
      });
      return created(res, device);
    },

    async unregisterDevice(req, res) {
      await deviceService.unregisterDevice({ actor: req.user, pushToken: req.params.pushToken });
      return noContent(res);
    },
  };
}

export { createDeviceController };
