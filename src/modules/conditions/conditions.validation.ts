import { z } from 'zod';

/** Condition code as used in product payloads and filters, e.g. "LIKE_NEW". */
export const conditionCode = z.string().trim().min(1).max(40).regex(/^[A-Z0-9_]+$/, 'Must be an upper-case condition code');

/** Comma-separated codes in a query string ("NEW,LIKE_NEW") -> string[]. */
export const conditionListQuery = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined))
  .pipe(z.array(conditionCode).optional());

export const createConditionSchema = z.object({
  name: z.string().trim().min(2).max(40),
  description: z.string().trim().max(300).optional(),
});
export const updateConditionSchema = createConditionSchema
  .extend({ sortOrder: z.number().int().min(0).max(1000) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'No fields to update');
export const conditionStatusSchema = z.object({ isActive: z.boolean() });
