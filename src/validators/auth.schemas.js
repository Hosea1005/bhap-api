import { z } from 'zod';
import { email, password, phone } from './common.schemas.js';

const register = z.object({
  name: z.string().trim().min(3).max(150),
  email,
  password,
  phone,
});

const login = z.object({ email, password: z.string().min(1) });

const refresh = z.object({ refreshToken: z.string().min(1) });

export {
  register,
  login,
  refresh,
};
