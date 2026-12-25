import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

import requestLogger from './middlewares/requestLogger.js';
import { requestContextMiddleware } from './utils/requestContext.js';

import { createRoutes } from './routes/index.js';
import { authenticate } from './middlewares/auth.js';
import { createUpload } from './middlewares/upload.js';
import {
  errorHandler,
  notFoundHandler,
} from './middlewares/errorHandler.js';
import { createControllers } from './controllers/index.js';
import { createDocsRouter } from './docs/index.js';

/**
 * Perakitan aplikasi Express.
 *
 * Satu hal yang TIDAK ada di sini dan memang tidak boleh ada:
 * express.static untuk folder storage. Isinya KTP dan slip gaji; kalau
 * dipasang, siapa pun yang menebak nama berkas bisa mengunduhnya tanpa login.
 * Berkas hanya keluar lewat GET /applications/:id/documents/:docId/file yang
 * memeriksa token dan kepemilikan lebih dulu.
 */
/** @param {Awaited<ReturnType<typeof import('./container.js').buildContainer>>} container */
function createApp(container) {
  const { env, services, integrations, repositories } = container;
  const app = express();

  // Di belakang proxy atau saat diakses dari HP lewat IP jaringan lokal,
  // req.ip dan req.secure hanya benar kalau header proxy dipercaya.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet());

  // Sebelum semua middleware lain supaya req.log terisi sepanjang siklus
  // request -- termasuk di errorHandler.js, yang sudah menunggu req.log
  // sejak awal (lihat middlewares/errorHandler.js).
  app.use(requestLogger);
  // traceId dibawa sampai ke event outbox -> RabbitMQ -> notification-service.
  app.use(requestContextMiddleware);

  // Origin disebut eksplisit, bukan '*'. Wildcard tidak bisa dipakai bersama
  // credentials: true, dan cookie refresh token untuk web memerlukannya.
  // Aplikasi mobile tidak terkena CORS sama sekali -- itu aturan browser.
  // Origin yang ditolak dicatat: browser hanya menampilkan "CORS error" dan
  // pustaka cors diam saja, jadi tanpa ini salah isi CORS_ORIGINS di server
  // tidak terlihat di log mana pun.
  const corsOrigins = new Set(env.http.corsOrigins);
  app.use(
    cors((req, callback) => {
      const origin = req.header('Origin');
      const allowed = !origin || corsOrigins.has(origin);
      if (!allowed) {
        req.log.warn(
          { origin, corsOrigins: env.http.corsOrigins },
          'origin ditolak CORS; tambahkan ke CORS_ORIGINS (Docker: WEB_ORIGINS) bila ini web kita'
        );
      }
      callback(null, {
        origin: allowed,
        credentials: true,
        // Supaya frontend bisa membaca traceId dari response (lihat requestLogger.js).
        exposedHeaders: ['x-trace-id'],
      });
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
      tokenService: integrations.tokenService,
      users: repositories.users,
    }),
    upload: createUpload({ maxUploadBytes: env.storage.maxUploadBytes }),
  };

  const controllers = createControllers(services);

  const apiRouter = createRoutes({ controllers, middlewares });

  // Daftar endpoint beserta aturannya tidak perlu terbuka di production.
  if (!env.isProduction) {
    app.use(
      '/api/v1/docs',
      createDocsRouter(apiRouter, { maxUploadBytes: env.storage.maxUploadBytes })
    );
  }

  app.use('/api/v1', apiRouter);

  // Keduanya harus terakhir, dan dalam urutan ini: notFound menangkap path
  // yang tidak cocok, errorHandler menangkap semua yang dilempar di atasnya.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export { createApp };
