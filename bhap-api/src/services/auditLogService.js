/** Riwayat perubahan data master (P1). Hanya baca; baris dibuat service lain. */
class AuditLogService {
  /**
   * @param {{
   *   auditLogs: import('../repositories/auditLogRepository.js').default
   * }} deps
   */
  constructor({ auditLogs }) {
    this.auditLogs = auditLogs;
  }

  async searchAuditLogs({ entityTypes, entityId, page }) {
    return this.auditLogs.search({ entityTypes, entityId }, page);
  }
}

export default AuditLogService;
