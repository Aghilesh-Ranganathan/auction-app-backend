import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { notFound } from '../../common/errors/AppError';
import { money } from '../../common/utils/money';
import { pageArgs } from '../../common/utils/pagination';
import { auctionInclude, baseView, bidderAliases, detailView } from './auctions.view';
import { listAuctionsQuery, bidsQuery } from './auctions.validation';

type ListQuery = z.infer<typeof listAuctionsQuery>;

export const auctionsService = {
  list: async (q: ListQuery) => {
    const price: Prisma.AuctionWhereInput[] = [];
    if (q.minPrice != null || q.maxPrice != null) {
      const range = { ...(q.minPrice != null ? { gte: q.minPrice } : {}), ...(q.maxPrice != null ? { lte: q.maxPrice } : {}) };
      // Effective price = current highest bid, or the starting price when there are no bids.
      price.push({ OR: [{ currentHighestBid: range }, { currentHighestBid: null, startingPrice: range }] });
    }
    const where: Prisma.AuctionWhereInput = {
      status: q.status,
      product: {
        status: 'PUBLISHED',
        ...(q.category ? { category: { slug: q.category } } : {}),
        ...(q.condition ? { condition: { in: q.condition } } : {}),
        ...(q.search
          ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { description: { contains: q.search, mode: 'insensitive' } }] }
          : {}),
      },
      AND: price,
    };
    const orderBy: Prisma.AuctionOrderByWithRelationInput[] =
      q.sortBy === 'newest'
        ? [{ startsAt: 'desc' }, { id: 'asc' }]
        : q.sortBy === 'highestBid'
          ? [{ currentHighestBid: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }]
          : [{ endsAt: 'asc' }, { id: 'asc' }];
    const [rows, total] = await Promise.all([
      prisma.auction.findMany({ where, orderBy, include: auctionInclude, ...pageArgs(q) }),
      prisma.auction.count({ where }),
    ]);
    return { items: rows.map(baseView), total };
  },

  detail: async (id: string, viewerId?: string) => {
    const a = await prisma.auction.findUnique({ where: { id }, include: auctionInclude });
    if (!a) throw notFound('Auction');
    return detailView(a, viewerId);
  },

  publicBids: async (id: string, q: z.infer<typeof bidsQuery>, viewerId?: string) => {
    const exists = await prisma.auction.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw notFound('Auction');
    const [bids, total, aliases] = await Promise.all([
      prisma.bid.findMany({
        where: { auctionId: id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, amount: true, createdAt: true, userId: true },
        ...pageArgs(q),
      }),
      prisma.bid.count({ where: { auctionId: id } }),
      bidderAliases(id),
    ]);
    return {
      items: bids.map((b) => ({
        id: b.id,
        amount: money(b.amount),
        createdAt: b.createdAt,
        bidder: aliases.get(b.userId),
        isMine: viewerId === b.userId,
      })),
      total,
    };
  },
};
