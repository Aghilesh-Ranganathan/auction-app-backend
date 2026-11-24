import { prisma } from '../../config/database';
import { notFound } from '../../common/errors/AppError';
import { money } from '../../common/utils/money';

export const winnersService = {
  // Admin result view. Also lists bids that were skipped because their bidder was blocked (ADR-0002).
  resultFor: async (auctionId: string) => {
    const auction = await prisma.auction.findUnique({
      where: { id: auctionId },
      include: { winner: { include: { user: { select: { id: true, name: true, email: true, phone: true } } } } },
    });
    if (!auction) throw notFound('Auction');
    const finished = ['COMPLETED', 'NO_BIDS', 'RESERVE_NOT_MET'].includes(auction.status);
    const skipped = finished
      ? await prisma.bid.findMany({
          where: { auctionId, user: { status: 'BLOCKED' } },
          orderBy: [{ amount: 'desc' }, { createdAt: 'asc' }],
          select: { id: true, amount: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
        })
      : [];
    return {
      auctionId,
      status: auction.status,
      finalizedAt: auction.finalizedAt,
      winner: auction.winner
        ? { user: auction.winner.user, bidId: auction.winner.winningBidId, amount: money(auction.winner.winningAmount) }
        : null,
      highestBid: money(auction.currentHighestBid),
      reservePrice: money(auction.reservePrice),
      skippedBids: skipped.map((b) => ({ id: b.id, amount: money(b.amount), createdAt: b.createdAt, user: b.user })),
      cancellation: auction.status === 'CANCELLED'
        ? { reason: auction.cancelReason, cancelledBy: auction.cancelledById, cancelledAt: auction.cancelledAt }
        : null,
    };
  },
};
