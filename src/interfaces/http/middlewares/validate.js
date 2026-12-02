'use strict';

const { ValidationError } = require('../../../domain/errors');

/**
 * Menjalankan skema zod atas body, query, atau params, lalu MENIMPA nilainya
 * dengan hasil parse.
 *
 * Penimpaan itu yang penting: skema melakukan coerce string query menjadi
 * angka dan boolean, jadi controller menerima `page` sebagai number, bukan
 * `"2"`. Tanpa penimpaan, setiap controller akan melakukan Number() sendiri
 * dan satu yang lupa akan mengirim string ke bind Oracle.
 *
 * Field yang tidak ada di skema dibuang, bukan ditolak. Klien lama yang masih
 * mengirim field usang tetap jalan, dan field asing tidak pernah sampai ke
 * repository.
 */
function validate(schemas) {
  function validateMiddleware(req, res, next) {
    const issues = [];

    for (const source of ['params', 'query', 'body']) {
      const schema = schemas[source];
      if (!schema) continue;

      const result = schema.safeParse(req[source] ?? {});
      if (result.success) {
        // req.query bersifat getter-only di Express 5; definisi ulang
        // propertinya membuat kode ini aman di Express 4 maupun 5.
        Object.defineProperty(req, source, {
          value: result.data,
          writable: true,
          configurable: true,
          enumerable: true,
        });
        continue;
      }

      for (const issue of result.error.issues) {
        issues.push({
          field: [source, ...issue.path].join('.'),
          issue: issue.code,
          message: issue.message,
        });
      }
    }

    if (issues.length > 0) {
      return next(new ValidationError('Data yang dikirim tidak valid.', issues));
    }
    return next();
  }

  // Dibaca penyusun dokumen OpenAPI.
  validateMiddleware.schemas = schemas;
  return validateMiddleware;
}

module.exports = { validate };
