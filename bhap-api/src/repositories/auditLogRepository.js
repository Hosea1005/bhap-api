import BaseRepository from '../database/BaseRepository.js';
import { toCamel, paginationClause, paginationBinds } from '../database/mapper.js';

/** Jejak perubahan data master (gry_audit_logs). Hanya INSERT dan SELECT. */
class AuditLogRepository {
  #db = new BaseRepository();

  /**
   * @param {{entityType: string, entityId: number, field: string,
   *          oldValue: unknown, newValue: unknown}[]} entries
   */
  async createMany(entries, { changedBy, reason }, tx) {
    for (const entry of entries) {
      await this.#db.write(
        `INSERT INTO gry_audit_logs (entity_type, entity_id, field, old_value, new_value, changed_by, reason)
         VALUES (:entityType, :entityId, :field, :oldValue, :newValue, :changedBy, :reason)`,
        {
          entityType: entry.entityType,
          entityId: entry.entityId,
          field: entry.field,
          oldValue: stringify(entry.oldValue),
          newValue: stringify(entry.newValue),
          changedBy: changedBy ?? null,
          reason: reason ? String(reason).slice(0, 500) : null,
        },
        tx
      );
    }
  }

  /** @param {{entityTypes?: string[], entityId?: number}} filter */
  async search(filter, page) {
    const where = ['1 = 1'];
    const binds = {};
    if (filter.entityTypes?.length) {
      const names = filter.entityTypes.map((type, index) => {
        binds[`type${index}`] = type;
        return `:type${index}`;
      });
      where.push(`l.entity_type IN (${names.join(', ')})`);
    }
    if (filter.entityId) {
      where.push('l.entity_id = :entityId');
      binds.entityId = filter.entityId;
    }
    const clause = where.join(' AND ');

    const total = await this.#db.read(`SELECT COUNT(*) AS total FROM gry_audit_logs l WHERE ${clause}`, binds);
    const rows = await this.#db.read(
      `SELECT l.audit_id, l.entity_type, l.entity_id, l.field, l.old_value, l.new_value,
              u.name AS changed_by_name, l.changed_at, l.reason
         FROM gry_audit_logs l
         LEFT JOIN gry_app_users u ON u.app_users_id = l.changed_by
        WHERE ${clause}
        ORDER BY l.changed_at DESC, l.audit_id DESC
        ${paginationClause()}`,
      { ...binds, ...paginationBinds(page) }
    );
    return {
      items: BaseRepository.all(rows, (row) => {
        const r = toCamel(row);
        return {
          auditId: r.auditId,
          entityType: r.entityType,
          entityId: r.entityId,
          field: r.field,
          oldValue: r.oldValue ?? null,
          newValue: r.newValue ?? null,
          changedByName: r.changedByName ?? null,
          changedAt: r.changedAt,
          reason: r.reason ?? null,
        };
      }),
      total: Number(toCamel(total.rows[0]).total),
    };
  }
}

function stringify(value) {
  if (value === null || value === undefined) return null;
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return text.slice(0, 4000);
}

export default AuditLogRepository;
