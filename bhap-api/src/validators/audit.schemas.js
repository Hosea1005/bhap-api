import { z } from 'zod';
import { id, pagination, csv } from './common.schemas.js';
import { AUDIT_ENTITY } from '../constants.js';

// entityType boleh banyak, dipisah koma: RATE,PROPERTY.
const searchAuditLogs = pagination.extend({
  entityType: csv(z.nativeEnum(AUDIT_ENTITY)).optional(),
  entityId: id.optional(),
});

export { searchAuditLogs };
