'use strict';

const { abstractMethod } = require('../../domain/shared/abstractMethod');

class TokenService {
  issueAccessToken(user) { abstractMethod('TokenService', 'issueAccessToken'); }
  issueRefreshToken(user) { abstractMethod('TokenService', 'issueRefreshToken'); }
  verifyAccessToken(token) { abstractMethod('TokenService', 'verifyAccessToken'); }
  verifyRefreshToken(token) { abstractMethod('TokenService', 'verifyRefreshToken'); }
}

module.exports = TokenService;
