import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { AppError } from '../errors/AppError';

export const signAccessToken = (user: { id: string; role: string }) =>
  jwt.sign({ sub: user.id, role: user.role }, env.JWT_ACCESS_SECRET, { expiresIn: env.ACCESS_TOKEN_TTL as any });

async function load(req: Request, required: boolean) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    if (required) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
    return;
  }
  let sub: string;
  try {
    sub = (jwt.verify(header.slice(7), env.JWT_ACCESS_SECRET) as any).sub;
  } catch {
    if (required) throw new AppError(401, 'INVALID_TOKEN', 'Invalid or expired access token');
    return;
  }
  // Role and status always come from the database, never the token (blocks apply immediately).
  const user = await prisma.user.findUnique({ where: { id: sub }, select: { id: true, role: true, status: true } });
  if (!user) {
    if (required) throw new AppError(401, 'INVALID_TOKEN', 'Account no longer exists');
    return;
  }
  req.user = user;
}

export const authenticate = (req: Request, _res: Response, next: NextFunction) => load(req, true).then(() => next(), next);
export const optionalAuth = (req: Request, _res: Response, next: NextFunction) => load(req, false).then(() => next(), next);

export const requireRole =
  (role: 'USER' | 'ADMIN') => (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
    if (req.user.role !== role) return next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions'));
    next();
  };

export const adminOnly = [authenticate, requireRole('ADMIN')];
