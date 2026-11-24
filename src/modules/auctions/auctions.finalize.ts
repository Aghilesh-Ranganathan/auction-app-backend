import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { NotificationInput, notify } from '../notifications/notifications.service';

const BATCH = 50;

/** SCHEDULED -> ACTIVE once start time is reached. Idempotent and multi-instance safe (single UPDATE). */
export async function activateDueAuctions() {
  return prisma.$executeRaw`UPDATE auctions SET status = 'ACTIVE', updated_at = now() WHERE status = 'SCHEDULED' AND starts_at <= now()`;
}

/**
 * Finalizes one auction in its own transaction. Returns the resulting status, or null if the
 * auction was not eligible / was locked by another worker.
 */
export async function finalizeAuction(auctionId: string) {
  return prisma.$transaction(async (tx) => {
    // SKIP LOCKED: if another worker holds it, we move on instead of waiting.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM auctions
      WHERE id = ${auctionId}::uuid AND status = 'ACTIVE' AND ends_at <= now()
      FOR UPDATE SKIP LOCKED`;
    if (!locked.length) return null; // re-check inside the lock: already finalized, cancelled, or busy

    const auction = await tx.auction.findUniqueOrThrow({ where: { id: auctionId }, include: { product: { select: { name: true } } } });

    // Participants (everyone who bid).
    const participants = await tx.bid.findMany({ where: { auctionId }, distinct: ['userId'], select: { userId: true } });

    // Highest *valid* bid: skip bids whose bidder is blocked at close (ADR-0002).
    const winningBid = await tx.bid.findFirst({
      where: { auctionId, user: { status: 'ACTIVE' } },
      orderBy: [{ amount: 'desc' }, { createdAt: 'asc' }],
    });

    const name = auction.product.name;
    const notices: NotificationInput[] = [];
    let status: 'COMPLETED' | 'NO_BIDS' | 'RESERVE_NOT_MET';

    if (!winningBid) {
      status = 'NO_BIDS';
    } else if (auction.reservePrice && winningBid.amount.lt(auction.reservePrice)) {
      status = 'RESERVE_NOT_MET';
      for (const p of participants) {
        const top = p.userId === winningBid.userId;
        notices.push({
          userId: p.userId,
          type: 'AUCTION_LOST',
          eventKey: `AUCTION_LOST:${auctionId}:${p.userId}`,
          title: 'Auction ended without a winner',
          message: top
            ? `Your bid on "${name}" was the highest, but the reserve price was not met, so there is no winner.`
            : `"${name}" ended without a winner because the reserve price was not met.`,
          data: { auctionId, reason: 'RESERVE_NOT_MET' },
        });
      }
    } else {
      status = 'COMPLETED';
      await tx.auctionWinner.create({
        data: { auctionId, userId: winningBid.userId, winningBidId: winningBid.id, winningAmount: winningBid.amount },
      });
      for (const p of participants) {
        const won = p.userId === winningBid.userId;
        notices.push({
          userId: p.userId,
          type: won ? 'AUCTION_WON' : 'AUCTION_LOST',
          eventKey: `${won ? 'AUCTION_WON' : 'AUCTION_LOST'}:${auctionId}:${p.userId}`,
          title: won ? 'You won the auction!' : 'Auction lost',
          message: won
            ? `Congratulations! You won "${name}" with a bid of ${winningBid.amount.toFixed(2)}.`
            : `Another bidder won "${name}".`,
          data: { auctionId, ...(won ? { amount: winningBid.amount.toFixed(2) } : { reason: 'OUTBID' }) },
        });
      }
    }

    await tx.auction.update({ where: { id: auctionId }, data: { status, finalizedAt: new Date() } });
    await notify(tx, notices);
    return status;
  });
}

/** Drains all overdue auctions, a bounded batch at a time. One failure never blocks the rest. */
export async function finalizeDueAuctions() {
  const failed = new Set<string>();
  let finalized = 0;
  for (let round = 0; round < 1000; round++) {
    const due = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM auctions WHERE status = 'ACTIVE' AND ends_at <= now() ORDER BY ends_at LIMIT ${BATCH + failed.size}`;
    const todo = due.filter((d) => !failed.has(d.id)).slice(0, BATCH);
    if (!todo.length) break;
    let progressed = false;
    for (const { id } of todo) {
      try {
        const res = await finalizeAuction(id);
        if (res) { finalized++; progressed = true; } else failed.add(id); // locked elsewhere: skip this tick
      } catch (err) {
        logger.error({ err, auctionId: id }, 'auction finalization failed');
        failed.add(id);
      }
    }
    if (!progressed) break;
  }
  return finalized;
}

export type Tx = Prisma.TransactionClient;
