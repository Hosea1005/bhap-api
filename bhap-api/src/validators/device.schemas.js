import { z } from 'zod';

const registerDevice = z.object({
  pushToken: z.string().trim().min(1).max(512),
  platform: z.enum(['android', 'ios']),
});

export { registerDevice };
