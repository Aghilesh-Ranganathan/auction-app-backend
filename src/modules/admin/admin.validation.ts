import { z } from 'zod';
import { paginationSchema } from '../../common/utils/pagination';

export const adminAuctionsQuery = z.object({
  status: z.enum(['SCHEDULED', 'ACTIVE', 'COMPLETED', 'NO_BIDS', 'RESERVE_NOT_MET', 'CANCELLED']).optional(),
  search: z.string().trim().min(1).max(100).optional(),
  ...paginationSchema,
});
export const cancelSchema = z.object({ reason: z.string().trim().min(5).max(500) });
export const adminUsersQuery = z.object({
  search: z.string().trim().min(1).max(100).optional(),
  status: z.enum(['ACTIVE', 'BLOCKED']).optional(),
  ...paginationSchema,
});
export const userStatusSchema = z.object({ status: z.enum(['ACTIVE', 'BLOCKED']) });
