import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/database';
import { finalizeDueAuctions } from '../../src/modules/auctions/auctions.finalize';
import { api, auth, bid, endNow, liveAuction, makeAdmin, makeCategory, makeProduct, makeUser, resetDb, url } from '../helpers';

let admin: { id: string; token: string };
beforeAll(async () => {
  await resetDb();
  admin = await makeAdmin();
});

describe('category detail', () => {
  it('returns the category with its active auctions and pagination meta', async () => {
    const a = await liveAuction(admin.token);
    const b = await liveAuction(admin.token); // different category
    const res = await api().get(url(`/categories/${a.categorySlug}`));
    expect(res.status).toBe(200);
    expect(res.body.data.slug).toBe(a.categorySlug);
    expect(res.body.data.auctions.map((x: any) => x.id)).toEqual([a.auctionId]);
    expect(res.body.meta.total).toBe(1);
    expect((await api().get(url('/categories/nope'))).status).toBe(404);
    void b;
  });
  it('hides inactive categories', async () => {
    const c = await makeCategory(admin.token, 'Hidden');
    await api().patch(url(`/admin/categories/${c.id}/status`)).set(auth(admin.token)).send({ isActive: false });
    expect((await api().get(url(`/categories/${c.slug}`))).status).toBe(404);
  });
});

describe('profile and my-auctions', () => {
  it('reads and updates the profile; phone clashes are rejected', async () => {
    const [u, other] = [await makeUser(), await makeUser()];
    const got = await api().get(url('/users/me')).set(auth(u.token));
    expect(got.body.data.passwordHash).toBeUndefined();
    const upd = await api().patch(url('/users/me')).set(auth(u.token)).send({ name: 'New Name', phone: '7000000001' });
    expect(upd.body.data).toMatchObject({ name: 'New Name', phone: '+917000000001' });
    const otherPhone = (await api().get(url('/users/me')).set(auth(other.token))).body.data.phone;
    const clash = await api().patch(url('/users/me')).set(auth(u.token)).send({ phone: otherPhone });
    expect(clash.body.errorCode).toBe('PHONE_TAKEN');
    expect((await api().patch(url('/users/me')).set(auth(u.token)).send({})).status).toBe(400);
    expect((await api().get(url('/users/me'))).status).toBe(401);
  });

  it('lists active participation, bid history with isHighest, and moves auctions to lost/won on close', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const [a, b] = [await makeUser(), await makeUser()];
    await bid(a.token, auctionId, '1000.00').expect(201);
    await bid(b.token, auctionId, '1100.00').expect(201);

    const active = await api().get(url('/users/me/auctions/active')).set(auth(a.token));
    expect(active.body.data.map((x: any) => x.id)).toEqual([auctionId]);
    expect(active.body.data[0].myHighestBid).toBe('1000.00');
    const mine = await api().get(url('/users/me/bids?limit=1')).set(auth(a.token));
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.data[0].isHighest).toBe(false);
    expect(mine.body.meta.total).toBe(1);
    expect((await api().get(url('/users/me/bids')).set(auth(b.token))).body.data[0].isHighest).toBe(true);

    await endNow(auctionId);
    await finalizeDueAuctions();
    expect((await api().get(url('/users/me/auctions/active')).set(auth(a.token))).body.data).toHaveLength(0);
    expect((await api().get(url('/users/me/auctions/lost')).set(auth(a.token))).body.data).toHaveLength(1);
    expect((await api().get(url('/users/me/auctions/won')).set(auth(b.token))).body.data[0].winningAmount).toBe('1100.00');
  });

  it('paginates notifications and filters unread', async () => {
    const { auctionId } = await liveAuction(admin.token);
    const users = await Promise.all([makeUser(), makeUser(), makeUser()]);
    await bid(users[0].token, auctionId, '1000.00');
    await bid(users[1].token, auctionId, '1100.00');
    await bid(users[2].token, auctionId, '1200.00');
    const unread = await api().get(url('/users/me/notifications?unread=true&limit=1')).set(auth(users[0].token));
    expect(unread.body.data).toHaveLength(1);
    await api().patch(url(`/users/me/notifications/${unread.body.data[0].id}/read`)).set(auth(users[0].token)).expect(200);
    expect((await api().get(url('/users/me/notifications?unread=true')).set(auth(users[0].token))).body.data).toHaveLength(0);
  });
});

describe('public discovery filters', () => {
  it('filters, searches and sorts auctions; validates the status filter', async () => {
    const cat = await makeCategory(admin.token, 'Filters');
    const pub = async (name: string, over: Record<string, unknown>) => {
      const pid = await makeProduct(admin.token, cat.id, { name, ...over });
      const r = await api().post(url(`/admin/products/${pid}/publish`)).set(auth(admin.token)).send({});
      return { id: r.body.data.id as string, pid };
    };
    const cheap = await pub('Cheap Zebra Radio', { description: 'vintage audio', condition: 'POOR', startingPrice: '500.00' });
    const mid = await pub('Mid Zebra Laptop', { description: 'office', condition: 'NEW', startingPrice: '5000.00' });
    const dear = await pub('Dear Camera', { description: 'zebra stripes lens', condition: 'LIKE_NEW', startingPrice: '9000.00' });
    const u = await makeUser();
    await bid(u.token, mid.id, '5000.00');
    await prisma.auction.update({ where: { id: cheap.id }, data: { endsAt: new Date(Date.now() + 3600_000) } }); // ends first

    const ids = async (qs: string) => (await api().get(url(`/auctions?category=${cat.slug}&${qs}`))).body.data.map((x: any) => x.id);
    expect((await ids('search=zebra')).sort()).toEqual([cheap.id, mid.id, dear.id].sort());
    expect(await ids('search=laptop')).toEqual([mid.id]);
    expect(await ids('condition=NEW,LIKE_NEW')).toHaveLength(2);
    expect(await ids('minPrice=1000&maxPrice=6000')).toEqual([mid.id]); // effective price: bid or starting
    expect((await ids('sortBy=endingSoon'))[0]).toBe(cheap.id);
    expect((await ids('sortBy=highestBid'))[0]).toBe(mid.id);
    expect((await ids('sortBy=newest'))[0]).toBeDefined();
    const page = await api().get(url(`/auctions?category=${cat.slug}&limit=2&page=2`));
    expect(page.body.data).toHaveLength(1);
    expect(page.body.meta).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect((await api().get(url('/auctions?status=CANCELLED'))).status).toBe(400);
    expect((await api().get(url('/auctions?limit=1000'))).status).toBe(400);

    const prods = await api().get(url(`/products?category=${cat.slug}&condition=POOR`));
    expect(prods.body.data.map((x: any) => x.id)).toEqual([cheap.pid]);
    expect(prods.body.data[0].reservePrice).toBeUndefined();
    const detail = await api().get(url(`/products/${mid.pid}`));
    expect(detail.body.data.auction.id).toBe(mid.id);
    expect(detail.body.data.auction.bidCount).toBe(1);
  });

  it('shows finished auctions via status filter but never drafts', async () => {
    const { auctionId } = await liveAuction(admin.token);
    await endNow(auctionId);
    await finalizeDueAuctions();
    const done = await api().get(url('/auctions?status=NO_BIDS&limit=100'));
    expect(done.body.data.map((x: any) => x.id)).toContain(auctionId);
    const cat = await makeCategory(admin.token);
    const draft = await makeProduct(admin.token, cat.id);
    expect((await api().get(url(`/products/${draft}`))).status).toBe(404);
    expect((await api().get(url('/products/not-a-uuid'))).status).toBe(400);
    const unknown = await api().get(url('/nope'));
    expect(unknown.status).toBe(404);
    expect(unknown.body.success).toBe(false);
  });
});

describe('admin views', () => {
  it('lists/filters auctions, shows bids with identities, and a user activity view', async () => {
    const { auctionId } = await liveAuction(admin.token, { reservePrice: '3000.00' });
    const u = await makeUser('Zed');
    await bid(u.token, auctionId, '1000.00');

    const list = await api().get(url('/admin/auctions?status=ACTIVE&limit=100')).set(auth(admin.token));
    expect(list.body.data.map((x: any) => x.id)).toContain(auctionId);
    expect(list.body.data.find((x: any) => x.id === auctionId).reservePrice).toBe('3000.00'); // admin sees reserve
    const one = await api().get(url(`/admin/auctions/${auctionId}`)).set(auth(admin.token));
    expect(one.body.data.bidCount).toBe(1);
    const bids = await api().get(url(`/admin/auctions/${auctionId}/bids`)).set(auth(admin.token));
    expect(bids.body.data[0].user.email).toBe(u.email);

    const users = await api().get(url('/admin/users?search=zed')).set(auth(admin.token));
    expect(users.body.data[0]).toMatchObject({ id: u.id, bidCount: 1, winCount: 0 });
    const activity = await api().get(url(`/admin/users/${u.id}`)).set(auth(admin.token));
    expect(activity.body.data.recentBids).toHaveLength(1);
    expect((await api().get(url('/admin/users')).set(auth(u.token))).status).toBe(403);
    expect((await api().patch(url(`/admin/users/${admin.id}/status`)).set(auth(admin.token)).send({ status: 'BLOCKED' })).body.errorCode).toBe('CANNOT_BLOCK_ADMIN');
    expect((await api().get(url('/admin/auctions/00000000-0000-0000-0000-000000000000')).set(auth(admin.token))).status).toBe(404);
  });

  it('dashboard reflects reality; admin product/category management works', async () => {
    const before = (await api().get(url('/admin/dashboard/summary')).set(auth(admin.token))).body.data;
    const { auctionId, productId } = await liveAuction(admin.token);
    const u = await makeUser();
    await bid(u.token, auctionId, '1000.00');
    await endNow(auctionId);
    await finalizeDueAuctions();
    const after = (await api().get(url('/admin/dashboard/summary')).set(auth(admin.token))).body.data;
    expect(after.totalProducts).toBe(before.totalProducts + 1);
    expect(after.completedAuctions).toBe(before.completedAuctions + 1);
    expect(after.totalUsers).toBe(before.totalUsers + 1);
    expect(after.recentWinners[0].user.id).toBe(u.id);
    expect(after.recentBids[0].amount).toBe('1000.00');

    // archive after completion is allowed; archived product disappears from public
    await api().patch(url(`/admin/products/${productId}/archive`)).set(auth(admin.token)).expect(200);
    expect((await api().get(url(`/products/${productId}`))).status).toBe(404);

    const cat = await makeCategory(admin.token, 'To Rename');
    await api().patch(url(`/admin/categories/${cat.id}`)).set(auth(admin.token)).send({ name: 'Renamed', description: 'd' }).expect(200);
    const cats = (await api().get(url('/admin/categories')).set(auth(admin.token))).body.data;
    expect(cats.find((c: any) => c.id === cat.id)).toMatchObject({ name: 'Renamed', slug: 'renamed', productCount: 0 });

    const draft = await makeProduct(admin.token, cat.id);
    const filtered = await api().get(url(`/admin/products?status=DRAFT&categoryId=${cat.id}`)).set(auth(admin.token));
    expect(filtered.body.data.map((p: any) => p.id)).toEqual([draft]);
    expect((await api().delete(url(`/admin/products/${productId}`)).set(auth(admin.token))).body.errorCode).toBe('PRODUCT_NOT_DRAFT');
    await api().delete(url(`/admin/products/${draft}`)).set(auth(admin.token)).expect(200);
    expect((await api().get(url(`/admin/products/${draft}`)).set(auth(admin.token))).status).toBe(404);
  });
});
