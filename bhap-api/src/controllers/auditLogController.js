import { paginated, readPagination } from '../presenters/response.js';

/**
 * @param {{
 *   auditLogService: import('../services/auditLogService.js').default
 * }} services
 */
function createAuditLogController({ auditLogService }) {
  return {
    async searchAuditLogs(req, res) {
      const page = readPagination(req.query);
      const result = await auditLogService.searchAuditLogs({
        entityTypes: req.query.entityType,
        entityId: req.query.entityId,
        page,
      });
      return paginated(res, result, page);
    },
  };
}

export { createAuditLogController };
