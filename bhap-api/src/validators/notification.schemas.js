import { z } from 'zod';
import { pagination, booleanish } from './common.schemas.js';

const listNotifications = pagination.extend({ unread: booleanish.optional() });

export { listNotifications };
