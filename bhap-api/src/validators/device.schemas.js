import { z } from 'zod';

const registerDevice = z.object({
  pushToken: z.string().trim().min(1).max(512),
  platform: z.enum(['android', 'ios']),
});

// N6: token di path, mis. DELETE /devices/{encodeURIComponent(token)}.
const deviceTokenParams = z.object({
  pushToken: registerDevice.shape.pushToken,
});

export { registerDevice, deviceTokenParams };
