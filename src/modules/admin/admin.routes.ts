import { Router } from 'express';
import { adminOnly } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { asyncHandler, ok } from '../../common/utils/response';
import { pageMeta } from '../../common/utils/pagination';
import { bidsQuery, idParam } from '../auctions/auctions.validation';
import { winnersService } from '../winners/winners.service';
import { adminService } from './admin.service';
import { adminAuctionsQuery, adminUsersQuery, cancelSchema, userStatusSchema } from './admin.validation';

export const adminRouter = Router();
adminRouter.use(adminOnly);

adminRouter.get('/auctions', validate({ query: adminAuctionsQuery }), asyncHandler(async (req, res) => {
  const { items, total } = await adminService.listAuctions(req.query as any);
  ok(res, items, 'Auctions fetched successfully', pageMeta(req.query as any, total));
}));
adminRouter.get('/auctions/:id', validate({ params: idParam }), asyncHandler(async (req, res) =>
  ok(res, await adminService.getAuction(req.params.id))));
adminRouter.get('/auctions/:id/bids', validate({ params: idParam, query: bidsQuery }), asyncHandler(async (req, res) => {
  const { items, total } = await adminService.auctionBids(req.params.id, req.query as any);
  ok(res, items, 'Bids fetched successfully', pageMeta(req.query as any, total));
}));
adminRouter.post('/auctions/:id/cancel', validate({ params: idParam, body: cancelSchema }), asyncHandler(async (req, res) =>
  ok(res, await adminService.cancelAuction(req.params.id, req.user!.id, req.body.reason), 'Auction cancelled')));
adminRouter.get('/auctions/:id/result', validate({ params: idParam }), asyncHandler(async (req, res) =>
  ok(res, await winnersService.resultFor(req.params.id))));

adminRouter.get('/dashboard/summary', asyncHandler(async (_req, res) => ok(res, await adminService.dashboard())));

adminRouter.get('/users', validate({ query: adminUsersQuery }), asyncHandler(async (req, res) => {
  const { items, total } = await adminService.listUsers(req.query as any);
  ok(res, items, 'Users fetched successfully', pageMeta(req.query as any, total));
}));
adminRouter.get('/users/:id', validate({ params: idParam }), asyncHandler(async (req, res) =>
  ok(res, await adminService.userActivity(req.params.id))));
adminRouter.patch('/users/:id/status', validate({ params: idParam, body: userStatusSchema }), asyncHandler(async (req, res) =>
  ok(res, await adminService.setUserStatus(req.params.id, req.body.status), 'User status updated')));
