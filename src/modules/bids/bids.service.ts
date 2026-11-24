import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError, conflict, forbidden, notFound } from '../../common/errors/AppError';
import { D, money } from '../../common/utils/money';
import { notify } from '../notifications/notifications.service';

type LockedAuction = {
  id: string;
  status: string;
  starts_at: Date;
  ends_at: Date;
  current_highest_bid: Prisma.Decimal | null;
  minimum_increment: Prisma.Decimal;
  starting_price: Prisma.Decimal;
  db_now: Date;
};

const MAX_BID_MULTIPLE = 100; // sanity cap against fat-finger bids

const state = (a: { currentHighestBid: Prisma.Decimal; minimumIncrement: Prisma.Decimal; endsAt: Date }) => ({
  currentHighestBid: money(a.currentHighestBid),
  minimumNextBid: money(a.currentHighestBid.plus(a.minimumIncrement)),
  endsAt: a.endsAt,
});

export const bidsService = {
  async place(userId: string, auctionId: string, amountStr: string, key: string) {
    const amount = D(amountStr);
    try {
      return await prisma.$transaction(
        async (tx) => {
          // 1. Serialize all bids (and finalization) on this auction.
          const rows = await tx.$queryRaw<LockedAuction[]>`
            SELECT id, status, starts_at, ends_at, current_highest_bid, minimum_increment, starting_price, now() AS db_now
            FROM auctions WHERE id = ${auctionId}::uuid FOR UPDATE`;
          const a = rows[0];
          if (!a) throw notFound('Auction');
          const now = a.db_now; // database clock is the single source of time
          const current = a.current_highest_bid ? D(a.current_highest_bid) : null;
          const increment = D(a.minimum_increment);

          // 2. Idempotent replay: same user + key returns the original bid.
          const prior = await tx.bid.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey: key } } });
          if (prior) {
            if (prior.auctionId !== auctionId || !prior.amount.equals(amount))
              throw conflict('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was used for a different request');
            const cur = await tx.auction.findUniqueOrThrow({ where: { id: auctionId } });
            return {
              replayed: true,
              bid: { id: prior.id, auctionId, amount: money(prior.amount), createdAt: prior.createdAt },
              auction: state({ currentHighestBid: cur.currentHighestBid ?? prior.amount, minimumIncrement: cur.minimumIncrement, endsAt: cur.endsAt }),
            };
          }

          // 3. Who is bidding (fresh from DB, so blocks apply immediately).
          const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true, status: true } });
          if (!user) throw new AppError(401, 'INVALID_TOKEN', 'Account no longer exists');
          if (user.role === 'ADMIN') throw forbidden('ADMIN_CANNOT_BID', 'Admin accounts cannot place bids');
          if (user.status === 'BLOCKED') throw forbidden('USER_BLOCKED', 'This account is blocked from bidding');

          // 4. Auction must be open right now, regardless of whether jobs have caught up.
          if (a.status === 'CANCELLED') throw conflict('AUCTION_CANCELLED', 'This auction was cancelled');
          if (!['ACTIVE', 'SCHEDULED'].includes(a.status) || now >= a.ends_at)
            throw conflict('AUCTION_ENDED', 'This auction has ended');
          if (now < a.starts_at) throw conflict('AUCTION_NOT_STARTED', 'This auction has not started yet');

          // 5. Cannot outbid yourself.
          const top = await tx.bid.findFirst({ where: { auctionId }, orderBy: [{ amount: 'desc' }, { createdAt: 'asc' }], select: { userId: true } });
          if (top?.userId === userId) throw conflict('ALREADY_HIGHEST_BIDDER', 'You already hold the highest bid');

          // 6. Amount rules.
          const minNext = current ? current.plus(increment) : D(a.starting_price);
          if (amount.lt(minNext) || (current && amount.lte(current)))
            throw new AppError(422, 'BID_TOO_LOW', `Bid must be at least ${minNext.toFixed(2)}`, { minimumNextBid: minNext.toFixed(2) });
          const ceiling = (current ?? D(a.starting_price)).times(MAX_BID_MULTIPLE);
          if (amount.gt(ceiling))
            throw new AppError(422, 'BID_TOO_HIGH', 'Bid is unreasonably high; please check the amount', { maximumBid: ceiling.toFixed(2) });

          // 7. Accept.
          const bid = await tx.bid.create({ data: { auctionId, userId, amount, idempotencyKey: key } });
          const updated = await tx.auction.update({
            where: { id: auctionId },
            data: { currentHighestBid: amount, status: 'ACTIVE' },
          });
          if (top && top.userId !== userId) {
            await notify(tx, [{
              userId: top.userId,
              type: 'OUTBID',
              eventKey: `OUTBID:${bid.id}:${top.userId}`,
              title: 'You have been outbid',
              message: `Someone placed a higher bid of ${amount.toFixed(2)}. Place a new bid to stay in the race.`,
              data: { auctionId, bidId: bid.id },
            }]);
          }
          return {
            replayed: false,
            bid: { id: bid.id, auctionId, amount: money(bid.amount), createdAt: bid.createdAt },
            auction: state({ currentHighestBid: amount, minimumIncrement: updated.minimumIncrement, endsAt: updated.endsAt }),
          };
        },
        { timeout: 10_000, maxWait: 5_000 },
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw conflict('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was used for a different request');
      throw e;
    }
  },
};
