import { z } from 'zod';

/**
 * Kontrak event dari bhap-api (outboxRelayService + RabbitMqEventPublisher).
 * Event yang tidak cocok ditolak SEKALI dan langsung masuk DLQ -- mencoba
 * ulang tidak akan pernah membuatnya valid.
 */
const STATUSES = [
  'SUBMITTED',
  'DOCUMENT_VERIFICATION',
  'CREDIT_SCORING',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
];

const applicationStatusChanged = z.object({
  eventId: z.string().uuid(),
  eventType: z.literal('application.status_changed'),
  version: z.literal(1),
  source: z.string().optional(),
  occurredAt: z.string().datetime({ offset: true }),
  traceId: z.string().max(64).nullable().optional(),
  data: z.object({
    applicationsId: z.number().int().positive(),
    applicationNumber: z.string().min(1).max(30),
    fromStatus: z.enum(STATUSES).nullable(),
    toStatus: z.enum(STATUSES),
    applicant: z.object({
      appUsersId: z.number().int().positive(),
      name: z.string().min(1).max(150),
      email: z.string().email().max(150),
    }),
  }),
});

class InvalidEventError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidEventError';
  }
}

/** @returns {z.infer<typeof applicationStatusChanged>} */
function parseApplicationEvent(raw) {
  const result = applicationStatusChanged.safeParse(raw);
  if (!result.success) {
    const detail = result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new InvalidEventError(`Event tidak valid: ${detail}`);
  }
  return result.data;
}

export { parseApplicationEvent, InvalidEventError, STATUSES };
