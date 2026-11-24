import { z } from 'zod';
import { BID_INPUT } from '../../common/utils/money';

export const placeBidSchema = z.object({
  amount: z.string().regex(BID_INPUT, 'Amount must be a decimal string with exactly 2 decimal places, e.g. "12500.00"'),
});

export const idempotencyKeySchema = z
  .string({ error: 'Idempotency-Key header is required' })
  .regex(/^[A-Za-z0-9_.:-]{8,128}$/, 'Idempotency-Key must be 8-128 chars of A-Z a-z 0-9 _ . : -');
