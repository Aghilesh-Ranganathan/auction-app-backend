import { Router } from 'express';
import { optionalAuth } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { asyncHandler, ok } from '../../common/utils/response';
import { pageMeta } from '../../common/utils/pagination';
import { auctionsService } from './auctions.service';
import { bidsQuery, idParam, listAuctionsQuery } from './auctions.validation';
import { bidsRouter } from '../bids/bids.routes';

export const auctionsRouter = Router();

auctionsRouter.get('/', validate({ query: listAuctionsQuery }), asyncHandler(async (req, res) => {
  const { items, total } = await auctionsService.list(req.query as any);
  ok(res, items, 'Auctions fetched successfully', pageMeta(req.query as any, total));
}));

auctionsRouter.get('/:id', optionalAuth, validate({ params: idParam }), asyncHandler(async (req, res) =>
  ok(res, await auctionsService.detail(req.params.id, req.user?.id), 'Auction details fetched successfully')));

auctionsRouter.get('/:id/bids', optionalAuth, validate({ params: idParam, query: bidsQuery }), asyncHandler(async (req, res) => {
  const { items, total } = await auctionsService.publicBids(req.params.id, req.query as any, req.user?.id);
  ok(res, items, 'Bid history fetched successfully', pageMeta(req.query as any, total));
}));

// POST /auctions/:id/bids
auctionsRouter.use('/:id/bids', bidsRouter);
