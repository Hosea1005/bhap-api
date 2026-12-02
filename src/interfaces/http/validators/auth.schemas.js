'use strict';

const { z } = require('zod');
const { email, password, phone } = require('./common.schemas');

const register = z.object({
  name: z.string().trim().min(3).max(150),
  email,
  password,
  phone,
});

const login = z.object({ email, password: z.string().min(1) });

const refresh = z.object({ refreshToken: z.string().min(1) });

module.exports = {
  register,
  login,
  refresh,
};
