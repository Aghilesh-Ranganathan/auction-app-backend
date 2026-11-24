import { Auction, Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { money } from '../../common/utils/money';

export const auctionInclude = {
  product: {
    include: {
      category: { select: { id: true, name: true, slug: true } },
      images: { orderBy: { sortOrder: 'asc' as const }, select: { id: true, imageUrl: true, sortOrder: true } },
    },
  },
  _count: { select: { bids: true } },
} satisfies Prisma.AuctionInclude;

export type AuctionWithRelations = Prisma.AuctionGetPayload<{ include: typeof auctionInclude }>;

export const minimumNextBid = (a: Pick<Auction, 'currentHighestBid' | 'minimumIncrement' | 'startingPrice'>) =>
  a.currentHighestBid ? a.currentHighestBid.plus(a.minimumIncrement) : a.startingPrice;

// "Bidder 1", "Bidder 2"... numbered by first bid within ONE auction (never reused across auctions).
export async function bidderAliases(auctionId: string): Promise<Map<string, string>> {
  const rows = await prisma.bid.groupBy({
    by: ['userId'],
    where: { auctionId },
    _min: { createdAt: true },
    orderBy: [{ _min: { createdAt: 'asc' } }, { userId: 'asc' }],
  });
  return new Map(rows.map((r, i) => [r.userId, `Bidder ${i + 1}`]));
}

export function baseView(a: AuctionWithRelations) {
  const open = a.status === 'ACTIVE' || a.status === 'SCHEDULED';
  return {
    id: a.id,
    status: a.status,
    product: {
      id: a.product.id,
      name: a.product.name,
      slug: a.product.slug,
      description: a.product.description,
      condition: a.product.condition,
      category: a.product.category,
      images: a.product.images,
    },
    currency: a.currency,
    startingPrice: money(a.startingPrice),
    currentHighestBid: money(a.currentHighestBid),
    minimumIncrement: money(a.minimumIncrement),
    minimumNextBid: open ? money(minimumNextBid(a)) : null,
    bidCount: a._count.bids,
    startsAt: a.startsAt,
    endsAt: a.endsAt,
    // The reserve amount is never public; only whether one exists and whether it is met.
    hasReserve: a.reservePrice != null,
    reserveMet: a.reservePrice == null ? null : a.currentHighestBid != null && a.currentHighestBid.gte(a.reservePrice),
    serverTime: new Date(),
  };
}

export async function detailView(a: AuctionWithRelations, viewerId?: string) {
  const [top, aliases] = await Promise.all([
    prisma.bid.findFirst({ where: { auctionId: a.id }, orderBy: [{ amount: 'desc' }, { createdAt: 'asc' }], select: { userId: true } }),
    bidderAliases(a.id),
  ]);
  return {
    ...baseView(a),
    highestBidderAlias: top ? aliases.get(top.userId) ?? null : null,
    isHighestBidder: viewerId && top ? top.userId === viewerId : false,
  };
}
