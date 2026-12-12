import { z } from 'zod';

/**
 * Kontrak event dari bhap-api (outboxRelayService + RabbitMqEventPublisher).
 * Event yang tidak cocok ditolak SEKALI dan langsung masuk DLQ -- mencoba
 * ulang tidak akan pernah membuatnya valid.
 */
const STATUSES = [
  'SUBMITTED',
  'DOCUMENT_VERIFICATION',
  'DOCUMENT_REVISION',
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
    // Diisi saat toStatus DOCUMENT_REVISION (YYYY-MM-DD).
    revisionDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    applicant: z.object({
      appUsersId: z.number().int().positive(),
      name: z.string().min(1).max(150),
      email: z.string().email().max(150),
    }),
    // Tujuan push (HP pemohon), disalin bhap-api dari gry_devices. Event lama
    // tanpa field ini tetap sah: dianggap tidak ada HP terdaftar.
    devices: z
      .array(
        z.object({
          pushToken: z.string().min(1).max(512),
          platform: z.enum(['android', 'ios']),
        })
      )
      .max(20)
      .default([]),
  }),
});

/**
 * Dari service auth (OutboxEvents.userRegistered) lewat outbox + relay milik
 * auth sendiri (source: 'auth'). Dikirim sekali saat registrasi nasabah berhasil.
 */
const userRegistered = z.object({
  eventId: z.string().uuid(),
  eventType: z.literal('user.registered'),
  version: z.literal(1),
  source: z.string().optional(),
  occurredAt: z.string().datetime({ offset: true }),
  traceId: z.string().max(64).nullable().optional(),
  data: z.object({
    appUsersId: z.number().int().positive(),
    name: z.string().min(1).max(150),
    email: z.string().email().max(150),
  }),
});

const SCHEMAS = {
  'application.status_changed': applicationStatusChanged,
  'user.registered': userRegistered,
};

class InvalidEventError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidEventError';
  }
}

function parseWith(schema, raw) {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const detail = result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new InvalidEventError(`Event tidak valid: ${detail}`);
  }
  return result.data;
}

/** @returns {z.infer<typeof applicationStatusChanged>} */
function parseApplicationEvent(raw) {
  return parseWith(applicationStatusChanged, raw);
}

/** Memilih skema dari eventType. Jenis yang tidak dikenal -> InvalidEventError (DLQ). */
function parseEvent(raw) {
  const schema = SCHEMAS[raw?.eventType];
  if (!schema) throw new InvalidEventError(`Event tidak valid: eventType tidak dikenal (${raw?.eventType ?? '-'})`);
  return parseWith(schema, raw);
}

const EVENT_TYPES = Object.keys(SCHEMAS);

export { parseApplicationEvent, parseEvent, InvalidEventError, STATUSES, EVENT_TYPES };
