'use strict';

const { abstractMethod } = require('../../domain/shared/abstractMethod');

/** Hashing password. Use case tidak pernah tahu bcrypt atau argon dipakai. */
class PasswordHasher {
  async hash(plain) { abstractMethod('PasswordHasher', 'hash'); }
  async compare(plain, hash) { abstractMethod('PasswordHasher', 'compare'); }
}

module.exports = PasswordHasher;
