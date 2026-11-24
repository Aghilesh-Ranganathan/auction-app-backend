import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/database';
import { api, auth, bid, endNow, liveAuction, makeAdmin, makeUser, resetDb, url } from '../helpers';

let admin: { id: string; token: string };
beforeAll(async () => {
  await resetDb();
  admin = await makeAdmin();
});

describe('bid placement', () => {
  it('accepts a valid bid and returns updated auction state', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const u = await makeUser();
    const res = await bid(u.token, auctionId, '1000.00');
    expect(res.status).toBe(201);
    expect(res.body.data.bid.amount).toBe('1000.00');
    expect(res.body.data.auction.currentHighestBid).toBe('1000.00');
    expect(res.body.data.auction.minimumNextBid).toBe('1100.00');
  });

  it('rejects below-start, equal, and below-increment bids with BID_TOO_LOW', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const [a, b] = [await makeUser(), await makeUser()];
    expect((await bid(a.token, auctionId, '999.99')).body.errorCode).toBe('BID_TOO_LOW');
    expect((await bid(a.token, auctionId, '1000.00')).status).toBe(201);
    expect((await bid(b.token, auctionId, '1000.00')).body.errorCode).toBe('BID_TOO_LOW'); // equal
    expect((await bid(b.token, auctionId, '1050.00')).body.errorCode).toBe('BID_TOO_LOW'); // below increment
    const ok = await bid(b.token, auctionId, '1100.00');
    expect(ok.status).toBe(201);
  });

  it('validates amount format and requires an Idempotency-Key', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const u = await makeUser();
    expect((await bid(u.token, auctionId, '1000')).status).toBe(400);
    expect((await bid(u.token, auctionId, '-5.00')).status).toBe(400);
    const noKey = await api().post(url(`/auctions/${auctionId}/bids`)).set(auth(u.token)).send({ amount: '1000.00' });
    expect(noKey.body.errorCode).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect((await bid(u.token, auctionId, '999999999.00')).body.errorCode).toBe('BID_TOO_HIGH');
  });

  it('rejects bids after the end time even though the job has not run', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const u = await makeUser();
    await endNow(auctionId);
    const res = await bid(u.token, auctionId, '1000.00');
    expect(res.status).toBe(409);
    expect(res.body.errorCode).toBe('AUCTION_ENDED');
  });

  it('rejects bids on cancelled and completed auctions', async () => {
    const u = await makeUser();
    const c = await liveAuction(admin.token);
    await api().post(url(`/admin/auctions/${c.auctionId}/cancel`)).set(auth(admin.token)).send({ reason: 'Item damaged' }).expect(200);
    expect((await bid(u.token, c.auctionId, '1000.00')).body.errorCode).toBe('AUCTION_CANCELLED');
    const d = await liveAuction(admin.token);
    await prisma.auction.update({ where: { id: d.auctionId }, data: { status: 'COMPLETED' } });
    expect((await bid(u.token, d.auctionId, '1000.00')).body.errorCode).toBe('AUCTION_ENDED');
  });

  it('does not accept bids before a scheduled start', async () => {
    const { auctionId } = await liveAuction(admin.token, {}, { startsAt: new Date(Date.now() + 3600_000).toISOString() });
    const u = await makeUser();
    expect((await bid(u.token, auctionId, '1000.00')).body.errorCode).toBe('AUCTION_NOT_STARTED');
  });

  it('blocks blocked users, admins, and the current highest bidder', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const [a, blocked] = [await makeUser(), await makeUser()];
    await prisma.user.update({ where: { id: blocked.id }, data: { status: 'BLOCKED' } });
    const r = await bid(blocked.token, auctionId, '1000.00');
    expect(r.status).toBe(403);
    expect(r.body.errorCode).toBe('USER_BLOCKED');
    expect((await bid(admin.token, auctionId, '1000.00')).body.errorCode).toBe('ADMIN_CANNOT_BID');
    await bid(a.token, auctionId, '1000.00').expect(201);
    expect((await bid(a.token, auctionId, '1100.00')).body.errorCode).toBe('ALREADY_HIGHEST_BIDDER');
  });

  it('concurrent bids of the same amount: exactly one wins', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const users = await Promise.all(Array.from({ length: 8 }, () => makeUser()));
    const results = await Promise.all(users.map((u) => bid(u.token, auctionId, '2000.00')));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.body.errorCode === 'BID_TOO_LOW')).toHaveLength(7);
    expect(await prisma.bid.count({ where: { auctionId } })).toBe(1);
  });

  it('concurrent increasing bids never corrupt the highest bid', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const users = await Promise.all(Array.from({ length: 10 }, () => makeUser()));
    const results = await Promise.all(users.map((u, i) => bid(u.token, auctionId, `${1000 + i * 100}.00`)));
    const accepted = results.filter((r) => r.status === 201);
    expect(accepted.length).toBeGreaterThanOrEqual(1);
    const bids = await prisma.bid.findMany({ where: { auctionId }, orderBy: { createdAt: 'asc' } });
    // accepted bids are strictly increasing in acceptance order
    for (let i = 1; i < bids.length; i++) expect(bids[i].amount.gt(bids[i - 1].amount)).toBe(true);
    const a = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
    expect(a.currentHighestBid!.equals(bids[bids.length - 1].amount)).toBe(true);
    expect(a.currentHighestBid!.equals(Math.max(...bids.map((b) => Number(b.amount))))).toBe(true);
  });

  it('idempotency: replay returns the same bid; key reuse with different data conflicts', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const [a, b] = [await makeUser(), await makeUser()];
    const first = await bid(a.token, auctionId, '1000.00', 'retry-key-0001');
    expect(first.status).toBe(201);
    await bid(b.token, auctionId, '1100.00').expect(201); // someone outbids in between
    const replay = await bid(a.token, auctionId, '1000.00', 'retry-key-0001');
    expect(replay.status).toBe(200);
    expect(replay.body.meta.replayed).toBe(true);
    expect(replay.body.data.bid.id).toBe(first.body.data.bid.id);
    expect(await prisma.bid.count({ where: { auctionId, userId: a.id } })).toBe(1);
    expect((await bid(a.token, auctionId, '1500.00', 'retry-key-0001')).body.errorCode).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('concurrent duplicate retries with one key create a single bid', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const u = await makeUser();
    const rs = await Promise.all(Array.from({ length: 5 }, () => bid(u.token, auctionId, '1000.00', 'same-key-12345')));
    expect(rs.every((r) => r.status === 201 || r.status === 200)).toBe(true);
    expect(await prisma.bid.count({ where: { auctionId } })).toBe(1);
  });

  it('notifies the previous highest bidder (once) and exposes only aliases publicly', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const [a, b] = [await makeUser('Alice'), await makeUser('Bob')];
    await bid(a.token, auctionId, '1000.00').expect(201);
    await bid(b.token, auctionId, '1100.00').expect(201);
    const notes = await api().get(url('/users/me/notifications')).set(auth(a.token));
    expect(notes.body.data.filter((n: any) => n.type === 'OUTBID')).toHaveLength(1);
    const pub = await api().get(url(`/auctions/${auctionId}/bids`)).set(auth(a.token));
    const text = JSON.stringify(pub.body);
    expect(text).not.toContain('@test.dev');
    expect(text).not.toContain('Alice');
    expect(pub.body.data.map((x: any) => x.bidder).sort()).toEqual(['Bidder 1', 'Bidder 2']);
    expect(pub.body.data.find((x: any) => x.isMine).bidder).toBe('Bidder 1');
    const detail = (await api().get(url(`/auctions/${auctionId}`)).set(auth(b.token))).body.data;
    expect(detail.highestBidderAlias).toBe('Bidder 2');
    expect(detail.isHighestBidder).toBe(true);
    expect(detail.bidCount).toBe(2);
  });
});
