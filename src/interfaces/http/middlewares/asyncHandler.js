'use strict';

/**
 * Membungkus handler async supaya error-nya sampai ke errorHandler.
 *
 * Express 4 tidak menangkap Promise yang reject: `throw` di dalam handler
 * async akan menjadi unhandled rejection dan request-nya menggantung sampai
 * timeout, tanpa satu pun baris di log. Satu pembungkus di sini menghapus
 * kebutuhan try/catch di setiap controller.
 */
function asyncHandler(handler) {
  return function wrapped(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

module.exports = { asyncHandler };
