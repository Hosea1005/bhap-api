'use strict';

/**
 * Use case autentikasi.
 *
 * Setiap kelas menerima dependensinya lewat constructor dan tidak pernah
 * memanggil `require` pada Oracle, Express, maupun env. Itu yang membuatnya
 * bisa diuji dengan objek tiruan: `new LoginUser({ users: fakeRepo, ... })`
 * berjalan tanpa database menyala.
 */

const RegisterUser = require('./RegisterUser');
const LoginUser = require('./LoginUser');
const RefreshAccessToken = require('./RefreshAccessToken');
const GetCurrentUser = require('./GetCurrentUser');
const ChangePassword = require('./ChangePassword');

module.exports = {
  RegisterUser,
  LoginUser,
  RefreshAccessToken,
  GetCurrentUser,
  ChangePassword,
};
