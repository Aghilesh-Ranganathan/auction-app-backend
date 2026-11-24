import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { env } from '../../config/env';

const handler = (_req: any, res: any) =>
  res.status(429).json({ success: false, message: 'Too many requests', errorCode: 'RATE_LIMITED', details: {} });

type Opts = { windowMs: number; limit: number; perUser?: boolean; enabled?: boolean };

/** Exported as a factory so tests can exercise real limits (the shared instances are off when NODE_ENV=test). */
export const makeLimiter = ({ windowMs, limit, perUser = false, enabled = env.NODE_ENV !== 'test' }: Opts) =>
  rateLimit({
    windowMs,
    limit,
    skip: () => !enabled,
    handler,
    keyGenerator: (req) => (perUser && req.user?.id) || ipKeyGenerator(req.ip ?? 'anon'),
    standardHeaders: true,
    legacyHeaders: false,
  });

export const authLimiter = makeLimiter({ windowMs: 15 * 60_000, limit: 30 });
export const bidLimiter = makeLimiter({ windowMs: 60_000, limit: 10, perUser: true });
