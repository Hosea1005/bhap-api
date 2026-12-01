'use strict';

const { Router } = require('express');
const rateLimit = require('express-rate-limit');

const { asyncHandler } = require('../../../shared/asyncHandler');
const { validate } = require('../middlewares/validate');
const { authorize } = require('../middlewares/auth');
const { normalizeUploadedFile } = require('../middlewares/upload');
const S = require('../validators/schemas');
const { ROLES } = require('../../../domain/constants');

const { ADMIN, STAFF, NASABAH } = ROLES;

/**
 * Seluruh route dalam satu berkas.
 *
 * Yang dicari saat membaca API adalah daftar lengkapnya: path apa saja yang
 * ada, siapa yang boleh, dan apa yang divalidasi. Memecahnya menjadi sebelas
 * berkas membuat pertanyaan itu butuh sebelas kali buka berkas. Isinya tetap
 * tipis karena setiap baris hanya merangkai middleware yang sudah ada.
 *
 * Urutan middleware selalu sama: authenticate -> authorize -> validate ->
 * controller. authenticate lebih dulu karena authorize membaca req.user;
 * validate terakhir supaya permintaan tanpa izin ditolak sebelum body-nya
 * sempat diurai.
 */
function createRoutes({ controllers, middlewares }) {
  const router = Router();
  const { auth, catalog, simulation, application, dashboard } = controllers;
  const { requireAuth, upload } = middlewares;

  const h = asyncHandler;

  // Rate limit login per email, bukan per IP: pembatasan per IP mudah
  // dilewati dan ikut memblokir pengguna lain di jaringan yang sama.
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => String(req.body?.email ?? req.ip).toLowerCase(),
    // express-rate-limit v7 memvalidasi keyGenerator kustom saat start dan
    // menolak kunci yang memuat IP mentah karena IPv6 tidak dinormalkan.
    // Kunci di sini memang bukan IP pada jalur normalnya, jadi validasinya
    // dimatikan untuk limiter ini saja.
    validate: false,
    handler: (req, res) =>
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.',
        },
      }),
  });

  // Simulasi publik tidak menyentuh database, tapi tetap dibatasi supaya
  // tidak dipakai sebagai beban gratis.
  const simulationLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
  });

  // ---------------------------------------------------------------- health
  router.get('/health', h(dashboard.health));

  // ------------------------------------------------------------------ auth
  router.post('/auth/register', validate({ body: S.register }), h(auth.register));
  router.post('/auth/login', loginLimiter, validate({ body: S.login }), h(auth.login));
  router.post('/auth/refresh', validate({ body: S.refresh.partial() }), h(auth.refresh));
  router.post('/auth/logout', requireAuth, h(auth.logout));

  // ----------------------------------------------------------------- users
  router.get('/users/me', requireAuth, h(auth.me));
  router.patch('/users/me', requireAuth, validate({ body: S.updateProfile }), h(auth.updateMe));
  router.patch(
    '/users/me/password',
    requireAuth,
    validate({ body: S.changePassword }),
    h(auth.changePassword)
  );
  router.get(
    '/users',
    requireAuth,
    authorize(ADMIN),
    validate({ query: S.listUsers }),
    h(auth.listUsers)
  );
  router.patch(
    '/users/:id/status',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.setUserStatus }),
    h(auth.setUserStatus)
  );

  // ------------------------------------------------------------ developers
  // Daftar developer tidak publik: informasi mitra bank bukan konsumsi umum.
  // Nasabah melihat nama developer di dalam detail properti.
  router.get('/developers', requireAuth, authorize(STAFF, ADMIN), h(catalog.listDevelopers));
  router.get(
    '/developers/:id',
    requireAuth,
    authorize(STAFF, ADMIN),
    validate({ params: S.idParam }),
    h(catalog.getDeveloper)
  );
  router.post(
    '/developers',
    requireAuth,
    authorize(ADMIN),
    validate({ body: S.createDeveloper }),
    h(catalog.createDeveloper)
  );
  router.patch(
    '/developers/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.updateDeveloper }),
    h(catalog.updateDeveloper)
  );

  // ----------------------------------------------------------------- rates
  router.get('/rates', validate({ query: S.listRates }), h(catalog.listRates));
  router.get('/rates/:id', validate({ params: S.idParam }), h(catalog.getRate));
  router.post(
    '/rates',
    requireAuth,
    authorize(ADMIN),
    validate({ body: S.createRate }),
    h(catalog.createRate)
  );
  router.patch(
    '/rates/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.updateRate }),
    h(catalog.updateRate)
  );

  // ------------------------------------------------------------ properties
  router.get('/properties', validate({ query: S.searchProperties }), h(catalog.searchProperties));
  router.get('/properties/:id', validate({ params: S.idParam }), h(catalog.getProperty));
  router.post(
    '/properties',
    requireAuth,
    authorize(ADMIN),
    validate({ body: S.createProperty }),
    h(catalog.createProperty)
  );
  router.patch(
    '/properties/:id',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.updateProperty }),
    h(catalog.updateProperty)
  );
  router.patch(
    '/properties/:id/status',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.idParam, body: S.setPropertyStatus }),
    h(catalog.setPropertyStatus)
  );

  router.get(
    '/properties/:id/images',
    validate({ params: S.idParam }),
    h(catalog.listImages)
  );
  router.post(
    '/properties/:id/images',
    requireAuth,
    authorize(ADMIN),
    upload.single('file'),
    normalizeUploadedFile,
    validate({ params: S.idParam, body: S.addPropertyImage }),
    h(catalog.addImage)
  );
  router.patch(
    '/properties/:id/images/:imageId/primary',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.propertyImageParams }),
    h(catalog.setPrimaryImage)
  );
  router.delete(
    '/properties/:id/images/:imageId',
    requireAuth,
    authorize(ADMIN),
    validate({ params: S.propertyImageParams }),
    h(catalog.removeImage)
  );

  // ----------------------------------------------------------- simulations
  router.post(
    '/simulations/installment',
    simulationLimiter,
    validate({ body: S.installment }),
    h(simulation.installment)
  );
  router.post(
    '/simulations/affordability',
    simulationLimiter,
    validate({ body: S.affordability }),
    h(simulation.affordability)
  );
  router.post(
    '/simulations',
    requireAuth,
    authorize(NASABAH),
    validate({ body: S.saveSimulation }),
    h(simulation.save)
  );
  router.get(
    '/simulations',
    requireAuth,
    authorize(NASABAH),
    validate({ query: S.listSimulations }),
    h(simulation.listMine)
  );
  router.delete(
    '/simulations/:id',
    requireAuth,
    authorize(NASABAH),
    validate({ params: S.idParam }),
    h(simulation.remove)
  );

  // ---------------------------------------------------------- applications
  router.post(
    '/applications',
    requireAuth,
    authorize(NASABAH),
    validate({ body: S.createApplication }),
    h(application.create)
  );
  router.get(
    '/applications',
    requireAuth,
    validate({ query: S.searchApplications }),
    h(application.search)
  );
  router.get(
    '/applications/:id',
    requireAuth,
    validate({ params: S.idParam }),
    h(application.detail)
  );
  router.get(
    '/applications/:id/timeline',
    requireAuth,
    validate({ params: S.idParam }),
    h(application.timeline)
  );

  router.post(
    '/applications/:id/documents',
    requireAuth,
    authorize(NASABAH),
    upload.single('file'),
    normalizeUploadedFile,
    validate({ params: S.idParam, body: S.uploadDocument }),
    h(application.uploadDocument)
  );
  router.get(
    '/applications/:id/documents',
    requireAuth,
    validate({ params: S.idParam }),
    h(application.listDocuments)
  );
  // Satu-satunya jalan keluar berkas dokumen. Folder penyimpanan TIDAK boleh
  // dipasang dengan express.static: isinya KTP dan slip gaji.
  router.get(
    '/applications/:id/documents/:docId/file',
    requireAuth,
    validate({ params: S.documentParams }),
    h(application.downloadDocument)
  );
  router.patch(
    '/applications/:id/documents/:docId/verify',
    requireAuth,
    authorize(STAFF),
    validate({ params: S.documentParams, body: S.verifyDocument }),
    h(application.verifyDocument)
  );

  router.post(
    '/applications/:id/score',
    requireAuth,
    authorize(STAFF),
    validate({ params: S.idParam }),
    h(application.runScoring)
  );
  router.get(
    '/applications/:id/score',
    requireAuth,
    validate({ params: S.idParam }),
    h(application.getScore)
  );

  // ADMIN sengaja TIDAK diizinkan memutus. gry_cek_validasi aturan 9
  // mensyaratkan pemutus ber-peran STAFF; kalau ADMIN diizinkan, view
  // validasi akan melaporkan barisnya sebagai bermasalah.
  router.post(
    '/applications/:id/decision',
    requireAuth,
    authorize(STAFF),
    validate({ params: S.idParam, body: S.decide }),
    h(application.decide)
  );

  // ------------------------------------------------------------- dashboard
  router.get('/dashboard/summary', requireAuth, authorize(STAFF, ADMIN), h(dashboard.summary));
  router.get('/dashboard/by-city', requireAuth, authorize(STAFF, ADMIN), h(dashboard.byCity));
  router.get('/dashboard/pipeline', requireAuth, authorize(STAFF, ADMIN), h(dashboard.pipeline));

  return router;
}

module.exports = { createRoutes };
