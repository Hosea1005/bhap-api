import { z } from 'zod';
import { pagination, booleanish, email, password, phone } from './common.schemas.js';
import { ROLES } from '../constants.js';

const updateProfile = z
  .object({ name: z.string().trim().min(3).max(150).optional(), phone })
  // Minimal satu field: PATCH kosong hampir selalu bug di sisi klien, dan
  // membalas 200 untuk permintaan yang tidak mengubah apa pun menyembunyikannya.
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Tidak ada field yang diubah.',
  });

const changePassword = z.object({
  currentPassword: z.string().min(1),
  newPassword: password,
});

const listUsers = pagination.extend({
  role: z.nativeEnum(ROLES).optional(),
  isActive: booleanish.optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

const setUserStatus = z.object({ isActive: z.boolean() });

const createUser = z.object({
  name: z.string().trim().min(3).max(150),
  email,
  password,
  phone,
  role: z.nativeEnum(ROLES),
});

const setUserRole = z.object({ role: z.nativeEnum(ROLES) });

export {
  updateProfile,
  changePassword,
  listUsers,
  setUserStatus,
  createUser,
  setUserRole,
};
