'use strict';

/**
 * Tipe bersama untuk berkas *.routes.js. Tidak ada kode di sini; hanya
 * anotasi supaya Ctrl+Click pada `auth.login` di route melompat ke method
 * controller-nya. Tanpa tipe, `controllers` hanyalah parameter tanpa bentuk
 * dan editor tidak tahu `auth` itu apa.
 *
 * @typedef {ReturnType<typeof import('../controllers').createControllers>} Controllers
 *
 * @typedef {object} RouteDeps
 * @property {Controllers} controllers
 * @property {Record<string, any>} middlewares requireAuth, upload, loginLimiter, ...
 */

module.exports = {};
