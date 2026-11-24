import { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import multer from 'multer';
import { ZodError } from 'zod';
import { AppError } from '../errors/AppError';
import { logger } from '../utils/logger';

const fail = (res: Response, status: number, errorCode: string, message: string, details: unknown = {}) =>
  res.status(status).json({ success: false, message, errorCode, details });

export const notFoundHandler = (_req: Request, res: Response) => fail(res, 404, 'NOT_FOUND', 'Route not found');

export const errorHandler = (err: any, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof AppError) return fail(res, err.status, err.errorCode, err.message, err.details ?? {});
  if (err instanceof ZodError)
    return fail(res, 400, 'VALIDATION_ERROR', 'Invalid request', err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  if (err instanceof multer.MulterError)
    return fail(res, err.code === 'LIMIT_FILE_SIZE' ? 413 : 400, 'UPLOAD_ERROR', err.message);
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
    return fail(res, 409, 'CONFLICT', 'Resource already exists', { target: (err.meta as any)?.target });
  if (err?.type === 'entity.parse.failed') return fail(res, 400, 'INVALID_JSON', 'Malformed JSON body');
  logger.error({ err, path: req.path }, 'unhandled error');
  return fail(res, 500, 'INTERNAL_ERROR', 'Something went wrong');
};
