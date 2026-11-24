import { Router } from 'express';
import { authenticate } from '../../common/middleware/auth';
import { bidLimiter } from '../../common/middleware/rateLimit';
import { validate } from '../../common/middleware/validate';
import { AppError } from '../../common/errors/AppError';
import { asyncHandler, ok } from '../../common/utils/response';
import { idParam } from '../auctions/auctions.validation';
import { bidsService } from './bids.service';
import { idempotencyKeySchema, placeBidSchema } from './bids.validation';

export const bidsRouter = Router({ mergeParams: true });

bidsRouter.post('/', authenticate, bidLimiter, validate({ params: idParam, body: placeBidSchema }), asyncHandler(async (req, res) => {
  const header = req.header('Idempotency-Key');
  if (!header) throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required');
  const key = idempotencyKeySchema.parse(header);
  const result = await bidsService.place(req.user!.id, req.params.id, req.body.amount, key);
  const { replayed, ...data } = result;
  ok(res, data, replayed ? 'Bid already placed (replayed)' : 'Bid placed successfully', { replayed }, replayed ? 200 : 201);
}));
