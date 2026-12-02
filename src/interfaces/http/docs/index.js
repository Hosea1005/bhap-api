'use strict';

const { Router } = require('express');
const swaggerUi = require('swagger-ui-express');

const { buildOpenApiSpec } = require('./openapi');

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

module.exports = { createDocsRouter };
