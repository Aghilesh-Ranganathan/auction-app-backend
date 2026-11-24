import { z } from 'zod';
import { env } from '../../config/env';

export const normalizePhone = (raw: string) => {
  let p = raw.replace(/[\s\-().]/g, '');
  if (!p.startsWith('+')) {
    p = p.replace(/^0+/, '');
    if (/^\d{10}$/.test(p)) p = env.DEFAULT_COUNTRY_CODE + p;
    p = '+' + p;
  }
  return p;
};

const phone = z
  .string()
  .transform(normalizePhone)
  .refine((p) => /^\+[1-9]\d{7,14}$/.test(p), 'Invalid phone number');

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  phone,
  password: z
    .string()
    .min(8)
    .max(72)
    .regex(/[A-Za-z]/, 'Password needs a letter')
    .regex(/\d/, 'Password needs a digit'),
});
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(72),
});
export const refreshSchema = z.object({ refreshToken: z.string().min(10) });
