import { z } from 'zod';
import { env } from '../../config/env';
import { MONEY_INPUT } from '../../common/utils/money';
import { paginationSchema } from '../../common/utils/pagination';

const amount = z.string().regex(MONEY_INPUT, 'Must be a decimal string with up to 2 places').refine((v) => Number(v) > 0, 'Must be greater than 0');
const condition = z.enum(['NEW', 'LIKE_NEW', 'GOOD', 'FAIR', 'POOR']);
const currency = z.string().length(3).toUpperCase().default(env.PLATFORM_CURRENCY);

export const createProductSchema = z
  .object({
    name: z.string().trim().min(3).max(200),
    description: z.string().trim().min(1).max(5000),
    categoryId: z.string().uuid(),
    condition,
    startingPrice: amount,
    minimumIncrement: amount,
    reservePrice: amount.optional(),
    currency,
  })
  .superRefine((v, ctx) => {
    if (v.currency !== env.PLATFORM_CURRENCY)
      ctx.addIssue({ code: 'custom', path: ['currency'], message: `Only ${env.PLATFORM_CURRENCY} is supported` });
    if (v.reservePrice && Number(v.reservePrice) < Number(v.startingPrice))
      ctx.addIssue({ code: 'custom', path: ['reservePrice'], message: 'Reserve price must be at least the starting price' });
  });

export const updateProductSchema = z
  .object({
    name: z.string().trim().min(3).max(200),
    description: z.string().trim().min(1).max(5000),
    categoryId: z.string().uuid(),
    condition,
    startingPrice: amount,
    minimumIncrement: amount,
    reservePrice: amount.nullable(),
    currency: z.string().length(3).toUpperCase(), // no default: absent means "unchanged"
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'No fields to update');

export const publishSchema = z.object({ startsAt: z.coerce.date().optional() });

export const publicProductsQuery = z.object({
  category: z.string().optional(),
  search: z.string().trim().min(1).max(100).optional(),
  condition: z.string().optional().transform((v) => (v ? v.split(',') : undefined)).pipe(z.array(condition).optional()),
  ...paginationSchema,
});

export const adminProductsQuery = z.object({
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  categoryId: z.string().uuid().optional(),
  search: z.string().trim().min(1).max(100).optional(),
  ...paginationSchema,
});

export const imageParams = z.object({ id: z.string().uuid(), imageId: z.string().uuid() });
