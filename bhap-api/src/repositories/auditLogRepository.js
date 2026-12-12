import BaseRepository from '../database/BaseRepository.js';
import { plain, pageOptions } from '../database/mapper.js';
import { AppUser, AuditLog } from '../database/models/index.js';
import { Op } from '../database/sql.js';
import pii from '../database/pii.js';

/** Jejak perubahan data master (gry_audit_logs). Hanya INSERT dan SELECT. */
class AuditLogRepository {
  #db = new BaseRepository();

  /**
   * @param {{entityType: string, entityId: number, field: string,
   *          oldValue: unknown, newValue: unknown}[]} entries
   */
  async createMany(entries, { changedBy, reason }, tx) {
    for (const entry of entries) {
      await this.#db.run(() =>
        AuditLog.create(
          {
            entityType: entry.entityType,
            entityId: entry.entityId,
            field: entry.field,
            oldValue: stringify(entry.oldValue),
            newValue: stringify(entry.newValue),
            changedBy: changedBy ?? null,
            reason: reason ? String(reason).slice(0, 500) : null,
          },
          BaseRepository.options(tx)
        )
      );
    }
  }

  /** @param {{entityTypes?: string[], entityId?: number}} filter */
  async search(filter, page) {
    const where = {};
    if (filter.entityTypes?.length) where.entityType = { [Op.in]: filter.entityTypes };
    if (filter.entityId) where.entityId = filter.entityId;

    const total = await this.#db.run(() => AuditLog.count({ where }));
    const rows = await this.#db.run(() =>
      AuditLog.findAll({
        attributes: ['auditId', 'entityType', 'entityId', 'field', 'oldValue', 'newValue', 'changedAt', 'reason'],
        include: [{ model: AppUser, as: 'actor', attributes: ['name'], required: false }],
        where,
        order: [['changedAt', 'DESC'], ['auditId', 'DESC']],
        ...pageOptions(page),
        raw: true,
        nest: true,
      })
    );
    return {
      items: rows.map((row) => {
        const { actor, ...r } = plain(row);
        return {
          auditId: r.auditId,
          entityType: r.entityType,
          entityId: r.entityId,
          field: r.field,
          oldValue: r.oldValue ?? null,
          newValue: r.newValue ?? null,
          changedByName: pii().decrypt(actor?.name ?? null),
          changedAt: r.changedAt,
          reason: r.reason ?? null,
        };
      }),
      total,
    };
  }
}

function stringify(value) {
  if (value === null || value === undefined) return null;
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return text.slice(0, 4000);
}

export default AuditLogRepository;
