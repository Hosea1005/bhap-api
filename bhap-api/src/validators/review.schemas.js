import { z } from 'zod';
import { APPROVAL_ACTION } from '../constants.js';

const decide = z.object({
  action: z.nativeEnum(APPROVAL_ACTION),
  notes: z.string().trim().max(1000).optional(),
});

const draftNotes = z.object({
  action: z.nativeEnum(APPROVAL_ACTION),
});

export {
  decide,
  draftNotes,
};
