/**
 * Mencatat perubahan data master ke gry_audit_logs (P1): satu baris per field
 * yang nilainya berbeda. Tanpa repository audit (mis. di test), tidak apa-apa.
 *
 * @param {import('../../repositories/auditLogRepository.js').default | undefined} auditLogs
 */
async function auditChanges(auditLogs, { entityType, entityId, before, after, fields, actor, reason, tx }) {
  if (!auditLogs) return;
  const entries = fields
    .filter((field) => !sameValue(before?.[field], after?.[field]))
    .map((field) => ({
      entityType,
      entityId,
      field,
      oldValue: before?.[field] ?? null,
      newValue: after?.[field] ?? null,
    }));
  if (entries.length === 0) return;
  await auditLogs.createMany(entries, { changedBy: actor?.appUsersId, reason }, tx);
}

function sameValue(a, b) {
  if ((a === null || a === undefined) && (b === null || b === undefined)) return true;
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
  return String(a) === String(b);
}

export { auditChanges };
