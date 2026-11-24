import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/database';
import { activateDueAuctions, finalizeAuction, finalizeDueAuctions } from '../../src/modules/auctions/auctions.finalize';
import { api, auth, bid, endNow, liveAuction, makeAdmin, makeUser, resetDb, url } from '../helpers';

let admin: { id: string; token: string };
beforeAll(async () => {
  await resetDb();
  admin = await makeAdmin();
});

const notes = async (token: string) => (await api().get(url('/users/me/notifications')).set(auth(token))).body.data as any[];

describe('winner finalization', () => {
  it('highest bidder wins; participants are notified; Won/Lost lists work', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const [a, b, c] = [await makeUser(), await makeUser(), await makeUser()];
    await bid(a.token, auctionId, '1000.00');
    await bid(b.token, auctionId, '1100.00');
    await bid(c.token, auctionId, '1200.00');
    await bid(a.token, auctionId, '1300.00');
    await endNow(auctionId);
    expect(await finalizeDueAuctions()).toBe(1);

    const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
    expect(auction.status).toBe('COMPLETED');
    expect(auction.finalizedAt).not.toBeNull();
    const winner = await prisma.auctionWinner.findUniqueOrThrow({ where: { auctionId } });
    expect(winner.userId).toBe(a.id);
    expect(winner.winningAmount.toFixed(2)).toBe('1300.00');

    expect((await notes(a.token)).map((n) => n.type)).toContain('AUCTION_WON');
    expect((await notes(b.token)).map((n) => n.type)).toContain('AUCTION_LOST');
    const won = await api().get(url('/users/me/auctions/won')).set(auth(a.token));
    expect(won.body.data.map((x: any) => x.id)).toEqual([auctionId]);
    const lost = await api().get(url('/users/me/auctions/lost')).set(auth(b.token));
    expect(lost.body.data.map((x: any) => x.id)).toEqual([auctionId]);
    expect(lost.body.data[0].lostReason).toBe('OUTBID');
    expect((await api().get(url('/users/me/auctions/won')).set(auth(b.token))).body.data).toHaveLength(0);

    const result = await api().get(url(`/admin/auctions/${auctionId}/result`)).set(auth(admin.token));
    expect(result.body.data.winner.user.id).toBe(a.id);
  });

  it('closes an auction with no bids as NO_BIDS without a winner', async () => {
    const { auctionId } = await liveAuction(admin.token);
    await endNow(auctionId);
    await finalizeDueAuctions();
    expect((await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } })).status).toBe('NO_BIDS');
    expect(await prisma.auctionWinner.count({ where: { auctionId } })).toBe(0);
  });

  it('applies the reserve price: RESERVE_NOT_MET has no winner and notifies as lost', async () => {
    const { auctionId } = await liveAuction(admin.token, { reservePrice: '5000.00' });
    const [a, b] = [await makeUser(), await makeUser()];
    await bid(a.token, auctionId, '1000.00');
    await bid(b.token, auctionId, '1100.00');
    await endNow(auctionId);
    await finalizeDueAuctions();
    expect((await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } })).status).toBe('RESERVE_NOT_MET');
    expect(await prisma.auctionWinner.count({ where: { auctionId } })).toBe(0);
    const top = (await notes(b.token)).find((n) => n.type === 'AUCTION_LOST');
    expect(top.message).toContain('reserve');
    expect((await notes(a.token)).map((n) => n.type)).toContain('AUCTION_LOST');
    const lost = await api().get(url('/users/me/auctions/lost')).set(auth(b.token));
    expect(lost.body.data[0].lostReason).toBe('RESERVE_NOT_MET');
  });

  it('meeting the reserve exactly produces a winner', async () => {
    const { auctionId } = await liveAuction(admin.token, { reservePrice: '1100.00' });
    const [a, b] = [await makeUser(), await makeUser()];
    await bid(a.token, auctionId, '1000.00');
    await bid(b.token, auctionId, '1100.00');
    await endNow(auctionId);
    await finalizeDueAuctions();
    expect((await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } })).status).toBe('COMPLETED');
  });

  it('is idempotent: running the job repeatedly yields one winner and no duplicate notifications', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const [a, b] = [await makeUser(), await makeUser()];
    await bid(a.token, auctionId, '1000.00');
    await bid(b.token, auctionId, '1100.00');
    await endNow(auctionId);
    await finalizeDueAuctions();
    await finalizeDueAuctions();
    expect(await finalizeAuction(auctionId)).toBeNull();
    expect(await prisma.auctionWinner.count({ where: { auctionId } })).toBe(1);
    expect((await notes(b.token)).filter((n) => n.type === 'AUCTION_WON')).toHaveLength(1);
    expect((await notes(a.token)).filter((n) => n.type === 'AUCTION_LOST')).toHaveLength(1);
  });

  it('two concurrent workers cannot create two winners', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const a = await makeUser();
    await bid(a.token, auctionId, '1000.00');
    await endNow(auctionId);
    const results = await Promise.all([finalizeAuction(auctionId), finalizeAuction(auctionId), finalizeAuction(auctionId)]);
    expect(results.filter((r) => r === 'COMPLETED')).toHaveLength(1);
    expect(await prisma.auctionWinner.count({ where: { auctionId } })).toBe(1);
    expect((await notes(a.token)).filter((n) => n.type === 'AUCTION_WON')).toHaveLength(1);
  });

  it('skips bids from users blocked before close (ADR-0002)', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const [a, b] = [await makeUser(), await makeUser()];
    await bid(a.token, auctionId, '1000.00');
    await bid(b.token, auctionId, '1100.00');
    await prisma.user.update({ where: { id: b.id }, data: { status: 'BLOCKED' } });
    await endNow(auctionId);
    await finalizeDueAuctions();
    const w = await prisma.auctionWinner.findUniqueOrThrow({ where: { auctionId } });
    expect(w.userId).toBe(a.id);
    expect(w.winningAmount.toFixed(2)).toBe('1000.00');
    const result = await api().get(url(`/admin/auctions/${auctionId}/result`)).set(auth(admin.token));
    expect(result.body.data.skippedBids).toHaveLength(1);
  });

  it('does not finalize auctions that are still running', async () => {
    const { auctionId } = await liveAuction(admin.token);
    await finalizeDueAuctions();
    expect((await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } })).status).toBe('ACTIVE');
  });

  it('activates scheduled auctions whose start time has arrived', async () => {
    const { auctionId } = await liveAuction(admin.token, {}, { startsAt: new Date(Date.now() + 3600_000).toISOString() });
    await prisma.auction.update({ where: { id: auctionId }, data: { startsAt: new Date(Date.now() - 1000) } });
    await activateDueAuctions();
    expect((await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } })).status).toBe('ACTIVE');
  });
});

describe('admin cancellation', () => {
  it('records reason/actor/timestamp, notifies bidders, archives the product, and is final', async () => {
    const { auctionId, productId } = await liveAuction(admin.token);
    const a = await makeUser();
    await bid(a.token, auctionId, '1000.00');
    const short = await api().post(url(`/admin/auctions/${auctionId}/cancel`)).set(auth(admin.token)).send({ reason: 'x' });
    expect(short.status).toBe(400);
    await api().post(url(`/admin/auctions/${auctionId}/cancel`)).set(auth(admin.token)).send({ reason: 'Defect found in item' }).expect(200);
    const row = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
    expect(row.status).toBe('CANCELLED');
    expect(row.cancelReason).toBe('Defect found in item');
    expect(row.cancelledById).toBe(admin.id);
    expect(row.cancelledAt).not.toBeNull();
    expect((await prisma.product.findUniqueOrThrow({ where: { id: productId } })).status).toBe('ARCHIVED');
    expect((await notes(a.token)).map((n) => n.type)).toContain('AUCTION_CANCELLED');
    expect(await prisma.bid.count({ where: { auctionId } })).toBe(1); // bids kept
    expect((await api().post(url(`/admin/auctions/${auctionId}/cancel`)).set(auth(admin.token)).send({ reason: 'Again please' })).status).toBe(409);
    await endNow(auctionId);
    await finalizeDueAuctions();
    expect(await prisma.auctionWinner.count({ where: { auctionId } })).toBe(0);
  });

  it('users only see their own notifications and can mark them read', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const [a, b] = [await makeUser(), await makeUser()];
    await bid(a.token, auctionId, '1000.00');
    await bid(b.token, auctionId, '1100.00');
    const n = (await notes(a.token))[0];
    expect((await api().patch(url(`/users/me/notifications/${n.id}/read`)).set(auth(b.token))).status).toBe(404);
    const read = await api().patch(url(`/users/me/notifications/${n.id}/read`)).set(auth(a.token));
    expect(read.body.data.readAt).not.toBeNull();
  });
});
