import { z } from 'zod';
import { paginationSchema } from '../../common/utils/pagination';

export const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(1000).optional(),
  imageUrl: z.string().url().max(2000).optional(),
});
export const updateCategorySchema = createCategorySchema.partial().refine((v) => Object.keys(v).length > 0, 'No fields to update');
export const statusSchema = z.object({ isActive: z.boolean() });
export const slugParam = z.object({ slug: z.string().min(1).max(100) });

export const categoryAuctionsQuery = z.object({
  sortBy: z.enum(['endingSoon', 'newest', 'highestBid']).default('endingSoon'),
  ...paginationSchema,
});
