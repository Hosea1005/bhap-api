import { ok } from '../presenters/response.js';

/**
 * @param {{ firebaseSessionService: import('../services/firebaseSessionService.js').default }} services
 */
function createFirebaseController({ firebaseSessionService }) {
  return {
    async createToken(req, res) {
      const session = await firebaseSessionService.createCustomToken({ actor: req.user });
      return ok(res, session);
    },
  };
}

export { createFirebaseController };
