import { Response } from 'express';

export const ok = (res: Response, data: unknown, message = 'OK', meta: unknown = {}, status = 200) =>
  res.status(status).json({ success: true, message, data, meta });

export const created = (res: Response, data: unknown, message = 'Created') => ok(res, data, message, {}, 201);

export const asyncHandler =
  (fn: (req: any, res: Response, next: any) => Promise<unknown>) => (req: any, res: Response, next: any) =>
    fn(req, res, next).catch(next);
