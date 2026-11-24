import { execSync } from 'child_process';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/database';
import { api, auth, resetDb, url } from '../helpers';

const run = (args = '') =>
  execSync(`npx tsx prisma/seed-sample.ts ${args}`, { env: { ...process.env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

beforeAll(resetDb);

describe('sample data seed (npm run db:seed:sample)', () => {
  it('loads a rich, rule-abiding dataset through the real services', async () => {
    const out = run();
    expect(out).toContain('Sample data loaded');

    const byStatus = Object.fromEntries((await prisma.auction.groupBy({ by: ['status'], _count: true })).map((g) => [g.status, g._count]));
    expect(byStatus).toEqual({ ACTIVE: 8, SCHEDULED: 2, COMPLETED: 3, NO_BIDS: 1, RESERVE_NOT_MET: 1, CANCELLED: 1 });
    expect(await prisma.product.count({ where: { status: 'DRAFT' } })).toBe(1);

    const auctions = await prisma.auction.findMany({ include: { bids: true, winner: true } });
    for (const a of auctions) {
      expect(a.endsAt.getTime() - a.startsAt.getTime()).toBe(24 * 3600_000);
      const max = a.bids.reduce((m, b) => (b.amount.gt(m) ? b.amount : m), a.bids[0]?.amount);
      if (a.bids.length) expect(a.currentHighestBid!.equals(max)).toBe(true);
      if (a.status === 'COMPLETED') expect(a.winner!.winningAmount.equals(max)).toBe(true);
      else expect(a.winner).toBeNull();
      for (const b of a.bids) expect(b.createdAt >= a.startsAt && b.createdAt <= a.endsAt).toBe(true);
    }
    expect(await prisma.auctionWinner.count()).toBe(3);
    expect(await prisma.notification.count({ where: { type: 'AUCTION_WON' } })).toBe(3);
  });

  it('sample users can log in and see sensible data; the blocked user cannot log in', async () => {
    const login = await api().post(url('/auth/login')).send({ email: 'aarav@sample.dev', password: 'Sample@123' });
    expect(login.status).toBe(200);
    const token = login.body.data.accessToken;
    expect((await api().get(url('/auctions'))).body.meta.total).toBe(8);
    expect((await api().get(url('/users/me/notifications')).set(auth(token))).body.meta.total).toBeGreaterThan(0);
    const blocked = await api().post(url('/auth/login')).send({ email: 'blocked@sample.dev', password: 'Sample@123' });
    expect(blocked.body.errorCode).toBe('USER_BLOCKED');
  });

  it('is safe to re-run, and --reset / --clear touch only sample data', async () => {
    expect(run()).toContain('already loaded');
    const real = await prisma.user.findFirst({ where: { email: { not: { endsWith: '@sample.dev' } }, role: 'USER' } });
    const before = await prisma.auction.count();
    expect(run('--reset')).toContain('Removed previous sample data');
    expect(await prisma.auction.count()).toBe(before);
    expect(run('--clear')).toContain('Removed sample data');
    expect(await prisma.auction.count()).toBe(0);
    expect(await prisma.user.count({ where: { email: { endsWith: '@sample.dev' } } })).toBe(0);
    expect(await prisma.category.count()).toBeGreaterThanOrEqual(9); // base data stays
    void real;
  });
});
