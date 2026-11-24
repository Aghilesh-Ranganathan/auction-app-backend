import { Router } from 'express';
import { authenticate } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { asyncHandler, ok } from '../../common/utils/response';
import { pageMeta, pageArgs } from '../../common/utils/pagination';
import { notFound } from '../../common/errors/AppError';
import { idParam } from '../auctions/auctions.validation';
import { notificationsService } from '../notifications/notifications.service';
import { usersService } from './users.service';
import { notificationsQuery, pageQuery, updateProfileSchema } from './users.validation';

export const usersRouter = Router();
usersRouter.use(authenticate);

usersRouter.get('/me', asyncHandler(async (req, res) => ok(res, await usersService.getProfile(req.user!.id))));
usersRouter.patch('/me', validate({ body: updateProfileSchema }), asyncHandler(async (req, res) =>
  ok(res, await usersService.updateProfile(req.user!.id, req.body), 'Profile updated')));

usersRouter.get('/me/bids', validate({ query: pageQuery }), asyncHandler(async (req, res) => {
  const { items, total } = await usersService.myBids(req.user!.id, req.query as any);
  ok(res, items, 'Bids fetched successfully', pageMeta(req.query as any, total));
}));

for (const kind of ['active', 'won', 'lost'] as const) {
  usersRouter.get(`/me/auctions/${kind}`, validate({ query: pageQuery }), asyncHandler(async (req, res) => {
    const { items, total } = await usersService.auctionsFor(req.user!.id, kind, req.query as any);
    ok(res, items, 'Auctions fetched successfully', pageMeta(req.query as any, total));
  }));
}

usersRouter.get('/me/notifications', validate({ query: notificationsQuery }), asyncHandler(async (req, res) => {
  const q = req.query as any;
  const { items, total } = await notificationsService.list(req.user!.id, pageArgs(q), q.unread === 'true');
  ok(res, items, 'Notifications fetched successfully', pageMeta(q, total));
}));
usersRouter.patch('/me/notifications/:id/read', validate({ params: idParam }), asyncHandler(async (req, res) => {
  const { n } = await notificationsService.markRead(req.user!.id, req.params.id);
  if (!n) throw notFound('Notification');
  ok(res, n, 'Notification marked as read');
}));
