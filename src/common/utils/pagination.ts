import { z } from 'zod';

export const paginationSchema = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

export const pageArgs = (q: { page: number; limit: number }) => ({ skip: (q.page - 1) * q.limit, take: q.limit });
export const pageMeta = (q: { page: number; limit: number }, total: number) => ({
  page: q.page,
  limit: q.limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / q.limit)),
});
