import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';

type Tx = Prisma.TransactionClient;
export type NotificationInput = {
  userId: string;
  type: 'OUTBID' | 'AUCTION_WON' | 'AUCTION_LOST' | 'AUCTION_CANCELLED';
  eventKey: string;
  title: string;
  message: string;
  data?: Prisma.InputJsonValue;
};

// Deduplicated by unique event_key: retries can never create a second copy.
export async function notify(tx: Tx, items: NotificationInput[]) {
  if (items.length === 0) return;
  await tx.notification.createMany({ data: items, skipDuplicates: true });
}

export const notificationsService = {
  list: async (userId: string, page: { skip: number; take: number }, unreadOnly: boolean) => {
    const where = { userId, ...(unreadOnly ? { readAt: null } : {}) };
    const [items, total] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...page,
        select: { id: true, type: true, title: true, message: true, data: true, readAt: true, createdAt: true },
      }),
      prisma.notification.count({ where }),
    ]);
    return { items, total };
  },
  markRead: async (userId: string, id: string) => {
    const res = await prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
    const n = await prisma.notification.findFirst({
      where: { id, userId },
      select: { id: true, type: true, title: true, message: true, data: true, readAt: true, createdAt: true },
    });
    return { n, changed: res.count };
  },
};
