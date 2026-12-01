'use strict';

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');

const { createRoutes } = require('./interfaces/http/routes');
const { authenticate } = require('./interfaces/http/middlewares/auth');
const { createUpload } = require('./interfaces/http/middlewares/upload');
const { errorHandler, notFoundHandler } = require('./interfaces/http/middlewares/errorHandler');
const { createAuthController } = require('./interfaces/http/controllers/authController');
const { createCatalogController } = require('./interfaces/http/controllers/catalogController');
const {
  createSimulationController,
  createApplicationController,
  createDashboardController,
} = require('./interfaces/http/controllers/applicationController');

/**
 * Perakitan aplikasi Express.
 *
 * Satu hal yang TIDAK ada di sini dan memang tidak boleh ada:
 * express.static untuk folder storage. Isinya KTP dan slip gaji; kalau
 * dipasang, siapa pun yang menebak nama berkas bisa mengunduhnya tanpa login.
 * Berkas hanya keluar lewat GET /applications/:id/documents/:docId/file yang
 * memeriksa token dan kepemilikan lebih dulu.
 */
/** @param {ReturnType<typeof import('./container').buildContainer>} container */
function createApp(container) {
  const { env, useCases, services, repositories } = container;
  const app = express();

  // Di belakang proxy atau saat diakses dari HP lewat IP jaringan lokal,
  // req.ip dan req.secure hanya benar kalau header proxy dipercaya.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet());

  // Origin disebut eksplisit, bukan '*'. Wildcard tidak bisa dipakai bersama
  // credentials: true, dan cookie refresh token untuk web memerlukannya.
  // Aplikasi mobile tidak terkena CORS sama sekali -- itu aturan browser.
  app.use(
    cors({
      origin: env.http.corsOrigins,
      credentials: true,
    })
  );

  // Tanpa cookie-parser, req.cookies selalu undefined dan alur refresh lewat
  // cookie diam-diam tidak pernah jalan -- gejalanya hanya terlihat sebagai
  // "web selalu minta login ulang", tanpa satu pun pesan error.
  app.use(cookieParser());

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));

  const middlewares = {
    requireAuth: authenticate({
      tokenService: services.tokenService,
      users: repositories.users,
    }),
    upload: createUpload({ maxUploadBytes: env.storage.maxUploadBytes }),
  };

  const controllers = {
    auth: createAuthController(useCases),
    catalog: createCatalogController(useCases),
    simulation: createSimulationController(useCases),
    application: createApplicationController(useCases),
    dashboard: createDashboardController(useCases),
  };

  app.use('/api/v1', createRoutes({ controllers, middlewares }));

  // Keduanya harus terakhir, dan dalam urutan ini: notFound menangkap path
  // yang tidak cocok, errorHandler menangkap semua yang dilempar di atasnya.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
