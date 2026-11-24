import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { conflict, forbidden, notFound } from '../../common/errors/AppError';
import { money } from '../../common/utils/money';
import { pageArgs } from '../../common/utils/pagination';
import { auctionInclude, baseView } from '../auctions/auctions.view';
import { notify } from '../notifications/notifications.service';
import { adminAuctionsQuery, adminUsersQuery } from './admin.validation';

const adminAuctionView = (a: Prisma.AuctionGetPayload<{ include: typeof auctionInclude }>) => ({
  ...baseView(a),
  reservePrice: money(a.reservePrice),
  finalizedAt: a.finalizedAt,
  cancelReason: a.cancelReason,
  cancelledAt: a.cancelledAt,
  cancelledBy: a.cancelledById,
});

export const adminService = {
  listAuctions: async (q: z.infer<typeof adminAuctionsQuery>) => {
    const where: Prisma.AuctionWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.search ? { product: { name: { contains: q.search, mode: 'insensitive' } } } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.auction.findMany({ where, include: auctionInclude, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], ...pageArgs(q) }),
      prisma.auction.count({ where }),
    ]);
    return { items: rows.map(adminAuctionView), total };
  },

  getAuction: async (id: string) => {
    const a = await prisma.auction.findUnique({ where: { id }, include: auctionInclude });
    if (!a) throw notFound('Auction');
    return adminAuctionView(a);
  },

  auctionBids: async (id: string, q: { page: number; limit: number }) => {
    if (!(await prisma.auction.findUnique({ where: { id }, select: { id: true } }))) throw notFound('Auction');
    const [rows, total] = await Promise.all([
      prisma.bid.findMany({
        where: { auctionId: id },
        orderBy: [{ amount: 'desc' }, { createdAt: 'asc' }],
        include: { user: { select: { id: true, name: true, email: true, phone: true, status: true } } },
        ...pageArgs(q),
      }),
      prisma.bid.count({ where: { auctionId: id } }),
    ]);
    return { items: rows.map((b) => ({ id: b.id, amount: money(b.amount), createdAt: b.createdAt, user: b.user })), total };
  },

  cancelAuction: async (id: string, adminId: string, reason: string) => {
    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM auctions WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked.length) throw notFound('Auction');
      if (!['SCHEDULED', 'ACTIVE'].includes(locked[0].status))
        throw conflict('AUCTION_NOT_CANCELLABLE', `A ${locked[0].status} auction cannot be cancelled`);
      const a = await tx.auction.update({
        where: { id },
        data: { status: 'CANCELLED', cancelReason: reason, cancelledById: adminId, cancelledAt: new Date() },
        include: auctionInclude,
      });
      // A cancelled auction is final; its product is archived (clone to retry).
      await tx.product.update({ where: { id: a.productId }, data: { status: 'ARCHIVED' } });
      const bidders = await tx.bid.findMany({ where: { auctionId: id }, distinct: ['userId'], select: { userId: true } });
      await notify(tx, bidders.map((b) => ({
        userId: b.userId,
        type: 'AUCTION_CANCELLED' as const,
        eventKey: `AUCTION_CANCELLED:${id}:${b.userId}`,
        title: 'Auction cancelled',
        message: `The auction for "${a.product.name}" was cancelled. Your bids will not result in a purchase.`,
        data: { auctionId: id },
      })));
      return adminAuctionView(a);
    });
  },

  dashboard: async () => {
    const [products, categories, active, completed, noBids, users, recentBids, recentWinners] = await Promise.all([
      prisma.product.count(),
      prisma.category.count(),
      prisma.auction.count({ where: { status: 'ACTIVE' } }),
      prisma.auction.count({ where: { status: 'COMPLETED' } }),
      prisma.auction.count({ where: { status: 'NO_BIDS' } }),
      prisma.user.count({ where: { role: 'USER' } }),
      prisma.bid.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
        select: { id: true, amount: true, createdAt: true, auctionId: true, user: { select: { id: true, name: true } } },
      }),
      prisma.auctionWinner.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
        select: { id: true, auctionId: true, winningAmount: true, createdAt: true, user: { select: { id: true, name: true } } },
      }),
    ]);
    return {
      totalProducts: products,
      totalCategories: categories,
      activeAuctions: active,
      completedAuctions: completed,
      auctionsWithNoBids: noBids,
      totalUsers: users,
      recentBids: recentBids.map((b) => ({ ...b, amount: money(b.amount) })),
      recentWinners: recentWinners.map((w) => ({ ...w, winningAmount: money(w.winningAmount) })),
    };
  },

  listUsers: async (q: z.infer<typeof adminUsersQuery>) => {
    const where: Prisma.UserWhereInput = {
      role: 'USER',
      ...(q.status ? { status: q.status } : {}),
      ...(q.search ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: { id: true, name: true, email: true, phone: true, status: true, createdAt: true, _count: { select: { bids: true, wins: true } } },
        ...pageArgs(q),
      }),
      prisma.user.count({ where }),
    ]);
    return {
      items: rows.map(({ _count, ...u }) => ({ ...u, bidCount: _count.bids, winCount: _count.wins })),
      total,
    };
  },

  userActivity: async (id: string) => {
    const user = await prisma.user.findFirst({ where: { id, role: 'USER' }, select: { id: true, name: true, email: true, phone: true, status: true, createdAt: true } });
    if (!user) throw notFound('User');
    const [bids, wins] = await Promise.all([
      prisma.bid.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, auctionId: true, amount: true, createdAt: true } }),
      prisma.auctionWinner.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, select: { auctionId: true, winningAmount: true, createdAt: true } }),
    ]);
    return {
      user,
      recentBids: bids.map((b) => ({ ...b, amount: money(b.amount) })),
      wins: wins.map((w) => ({ ...w, winningAmount: money(w.winningAmount) })),
    };
  },

  setUserStatus: async (id: string, status: 'ACTIVE' | 'BLOCKED') => {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw notFound('User');
    if (user.role === 'ADMIN') throw forbidden('CANNOT_BLOCK_ADMIN', 'Admin accounts cannot be blocked');
    const updated = await prisma.user.update({ where: { id }, data: { status }, select: { id: true, name: true, email: true, status: true } });
    if (status === 'BLOCKED') // kill sessions so refresh stops too
      await prisma.refreshSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    return updated;
  },
};
