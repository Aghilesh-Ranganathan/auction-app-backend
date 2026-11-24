import { z } from 'zod';
import { paginationSchema } from '../../common/utils/pagination';
import { conditionListQuery } from '../conditions/conditions.validation';

export const idParam = z.object({ id: z.string().uuid() });

const PUBLIC_STATUSES = ['ACTIVE', 'SCHEDULED', 'COMPLETED', 'NO_BIDS', 'RESERVE_NOT_MET'] as const;

export const listAuctionsQuery = z
  .object({
    category: z.string().optional(),
    search: z.string().trim().min(1).max(100).optional(),
    status: z.enum(PUBLIC_STATUSES).default('ACTIVE'),
    condition: conditionListQuery,
    minPrice: z.coerce.number().nonnegative().optional(),
    maxPrice: z.coerce.number().nonnegative().optional(),
    sortBy: z.enum(['endingSoon', 'newest', 'highestBid']).default('endingSoon'),
    ...paginationSchema,
  });

export const bidsQuery = z.object(paginationSchema);
