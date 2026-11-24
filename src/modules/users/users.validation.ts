import { z } from 'zod';
import { paginationSchema } from '../../common/utils/pagination';
import { normalizePhone } from '../auth/auth.validation';

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    phone: z.string().transform(normalizePhone).refine((p) => /^\+[1-9]\d{7,14}$/.test(p), 'Invalid phone number'),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'No fields to update');

export const pageQuery = z.object(paginationSchema);
export const notificationsQuery = z.object({ unread: z.enum(['true', 'false']).optional(), ...paginationSchema });
