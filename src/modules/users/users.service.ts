import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { conflict } from '../../common/errors/AppError';
import { money } from '../../common/utils/money';
import { pageArgs } from '../../common/utils/pagination';
import { auctionInclude, baseView } from '../auctions/auctions.view';

type Page = { page: number; limit: number };
const TERMINAL_WITH_RESULT = ['COMPLETED', 'RESERVE_NOT_MET'] as const;

export const usersService = {
  getProfile: (id: string) =>
    prisma.user.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, email: true, phone: true, role: true, status: true, createdAt: true } }),

  updateProfile: async (id: string, data: { name?: string; phone?: string }) => {
    if (data.phone) {
      const clash = await prisma.user.findUnique({ where: { phone: data.phone } });
      if (clash && clash.id !== id) throw conflict('PHONE_TAKEN', 'Phone number is already registered');
    }
    return prisma.user.update({
      where: { id },
      data,
      select: { id: true, name: true, email: true, phone: true, role: true, status: true, createdAt: true },
    });
  },

  myBids: async (userId: string, q: Page) => {
    const [rows, total] = await Promise.all([
      prisma.bid.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: { auction: { select: { id: true, status: true, endsAt: true, currentHighestBid: true, product: { select: { id: true, name: true } } } } },
        ...pageArgs(q),
      }),
      prisma.bid.count({ where: { userId } }),
    ]);
    return {
      items: rows.map((b) => ({
        id: b.id,
        amount: money(b.amount),
        createdAt: b.createdAt,
        auction: {
          id: b.auction.id,
          status: b.auction.status,
          endsAt: b.auction.endsAt,
          currentHighestBid: money(b.auction.currentHighestBid),
          productName: b.auction.product.name,
        },
        isHighest: b.auction.currentHighestBid != null && b.amount.equals(b.auction.currentHighestBid),
      })),
      total,
    };
  },

  auctionsFor: async (userId: string, kind: 'active' | 'won' | 'lost', q: Page) => {
    let where: Prisma.AuctionWhereInput;
    if (kind === 'active') where = { status: 'ACTIVE', bids: { some: { userId } } };
    else if (kind === 'won') where = { winner: { userId } };
    else where = { status: { in: [...TERMINAL_WITH_RESULT, 'NO_BIDS'] }, bids: { some: { userId } }, NOT: { winner: { userId } } };
    const [rows, total] = await Promise.all([
      prisma.auction.findMany({ where, include: { ...auctionInclude, winner: { select: { userId: true } } }, orderBy: [{ endsAt: 'desc' }, { id: 'asc' }], ...pageArgs(q) }),
      prisma.auction.count({ where }),
    ]);
    const mine = await prisma.bid.groupBy({ by: ['auctionId'], where: { userId, auctionId: { in: rows.map((r) => r.id) } }, _max: { amount: true } });
    const myMax = new Map(mine.map((m) => [m.auctionId, m._max.amount]));
    return {
      items: rows.map((a) => ({
        ...baseView(a),
        myHighestBid: money(myMax.get(a.id) ?? null),
        ...(kind === 'lost' ? { lostReason: a.status === 'RESERVE_NOT_MET' ? 'RESERVE_NOT_MET' : 'OUTBID' } : {}),
        ...(kind === 'won' ? { winningAmount: money(a.currentHighestBid) } : {}),
      })),
      total,
    };
  },
};
