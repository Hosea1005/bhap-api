import { asyncHandler as h } from '../middlewares/asyncHandler.js';
import { validate } from '../middlewares/validate.js';
import { authorize } from '../middlewares/auth.js';
import * as S from '../validators/index.js';
import { ROLES } from '../constants.js';

const { NASABAH, STAFF, APPROVER, CREDIT_ADMIN, ADMIN } = ROLES;

/**
 * R1-R4: akad kredit dan SPK (dokumen 35 §3). Batas cabang dan kepemilikan
 * (404) diperiksa AkadService lewat application.assertVisibleTo.
 *
 * @param {import('express').Router} router
 * @param {import('./types.js').RouteDeps} deps
 */
function registerAkadRoutes(router, { controllers, middlewares }) {
  const { akad } = controllers;
  const { requireAuth } = middlewares;

  router.post(
    '/applications/:id/akad',
    requireAuth,
    authorize(CREDIT_ADMIN),
    validate({ params: S.idParam, body: S.scheduleAkad }),
    h(akad.schedule)
  );
  router.patch(
    '/applications/:id/akad',
    requireAuth,
    authorize(CREDIT_ADMIN),
    validate({ params: S.idParam, body: S.updateAkad }),
    h(akad.update)
  );
  router.get(
    '/applications/:id/akad',
    requireAuth,
    authorize(NASABAH, STAFF, APPROVER, CREDIT_ADMIN, ADMIN),
    validate({ params: S.idParam }),
    h(akad.detail)
  );
  // ADMIN tidak membaca berkas berisi data pribadi, sama dengan file dokumen.
  router.get(
    '/applications/:id/credit-letter',
    requireAuth,
    authorize(NASABAH, STAFF, APPROVER, CREDIT_ADMIN),
    validate({ params: S.idParam }),
    h(akad.creditLetter)
  );
}

export { registerAkadRoutes };
