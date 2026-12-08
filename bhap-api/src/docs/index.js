import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';

import { buildOpenApiSpec } from './openapi.js';

// Tanpa upgrade-insecure-requests bawaan helmet: saat dibuka lewat IP jaringan
// lokal (http), direktif itu memaksa aset halaman diminta lewat https.
const DOCS_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
].join('; ');

/** Swagger UI di `/`, dokumen mentahnya di `/openapi.json`. */
function createDocsRouter(apiRouter, options) {
  const spec = buildOpenApiSpec(apiRouter, options);
  const router = Router();

  router.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', DOCS_CSP);
    next();
  });
  router.get('/openapi.json', (req, res) => res.json(spec));
  router.use('/', swaggerUi.serve, swaggerUi.setup(spec));

  return router;
}

export { createDocsRouter };
