import { beforeAll, describe, expect, it } from 'vitest';
import { api, auth, liveAuction, makeAdmin, makeCategory, makeProduct, makeUser, resetDb, url } from '../helpers';

let admin: { id: string; token: string };
beforeAll(async () => {
  await resetDb();
  admin = await makeAdmin();
});

describe('categories and products', () => {
  it('admin creates a category; duplicates are rejected; public list shows only active ones', async () => {
    const c = await makeCategory(admin.token, 'Mobiles');
    expect((await api().post(url('/admin/categories')).set(auth(admin.token)).send({ name: 'Mobiles' })).status).toBe(409);
    await api().patch(url(`/admin/categories/${c.id}/status`)).set(auth(admin.token)).send({ isActive: false }).expect(200);
    const list = await api().get(url('/categories'));
    expect(list.body.data.find((x: any) => x.slug === 'mobiles')).toBeUndefined();
  });

  it('user cannot create or update products', async () => {
    const user = await makeUser();
    const cat = await makeCategory(admin.token);
    const res = await api().post(url('/admin/products')).set(auth(user.token)).send({ name: 'x' });
    expect(res.status).toBe(403);
    const pid = await makeProduct(admin.token, cat.id);
    expect((await api().patch(url(`/admin/products/${pid}`)).set(auth(user.token)).send({ name: 'hack' })).status).toBe(403);
  });

  it('publishing creates a 24-hour ACTIVE auction listed under the right category', async () => {
    const { auctionId, productId, categorySlug } = await liveAuction(admin.token);
    const a = (await api().get(url(`/auctions/${auctionId}`))).body.data;
    expect(a.status).toBe('ACTIVE');
    expect(new Date(a.endsAt).getTime() - new Date(a.startsAt).getTime()).toBe(24 * 3600 * 1000);
    expect(a.minimumNextBid).toBe('1000.00');
    const list = await api().get(url(`/auctions?category=${categorySlug}`));
    expect(list.body.data.map((x: any) => x.id)).toContain(auctionId);
    const other = await api().get(url('/auctions?category=does-not-exist'));
    expect(other.body.data).toHaveLength(0);
    const prod = (await api().get(url(`/products/${productId}`))).body.data;
    expect(prod.reservePrice).toBeUndefined();
  });

  it('inactive categories cannot be used for publishing', async () => {
    const cat = await makeCategory(admin.token);
    const pid = await makeProduct(admin.token, cat.id);
    await api().patch(url(`/admin/categories/${cat.id}/status`)).set(auth(admin.token)).send({ isActive: false });
    const res = await api().post(url(`/admin/products/${pid}/publish`)).set(auth(admin.token)).send({});
    expect(res.status).toBe(400);
    expect(res.body.errorCode).toBe('CATEGORY_INACTIVE');
    const create = await api().post(url('/admin/products')).set(auth(admin.token)).send({
      name: 'Another', description: 'd', categoryId: cat.id, condition: 'NEW', startingPrice: '10.00', minimumIncrement: '1.00',
    });
    expect(create.body.errorCode).toBe('CATEGORY_INACTIVE');
  });

  it('requires an image to publish, and rejects a second publish', async () => {
    const cat = await makeCategory(admin.token);
    const pid = await makeProduct(admin.token, cat.id, {}, false);
    expect((await api().post(url(`/admin/products/${pid}/publish`)).set(auth(admin.token)).send({})).body.errorCode).toBe('IMAGES_REQUIRED');
    const live = await liveAuction(admin.token);
    expect((await api().post(url(`/admin/products/${live.productId}/publish`)).set(auth(admin.token)).send({})).body.errorCode).toBe('PRODUCT_NOT_DRAFT');
  });

  it('schedules a future start as SCHEDULED, hidden from the active list', async () => {
    const startsAt = new Date(Date.now() + 3600_000).toISOString();
    const { auctionId } = await liveAuction(admin.token, {}, { startsAt });
    const a = (await api().get(url(`/auctions/${auctionId}`))).body.data;
    expect(a.status).toBe('SCHEDULED');
    const active = await api().get(url('/auctions?limit=100'));
    expect(active.body.data.map((x: any) => x.id)).not.toContain(auctionId);
    const past = await api().post(url(`/admin/products/${await makeProduct(admin.token, (await makeCategory(admin.token)).id)}/publish`))
      .set(auth(admin.token)).send({ startsAt: new Date(Date.now() - 3600_000).toISOString() });
    expect(past.body.errorCode).toBe('INVALID_START');
  });

  it('freezes auction terms after publish and blocks archiving a live auction', async () => {
    const { productId } = await liveAuction(admin.token);
    const locked = await api().patch(url(`/admin/products/${productId}`)).set(auth(admin.token)).send({ startingPrice: '1.00' });
    expect(locked.body.errorCode).toBe('PRODUCT_FIELD_LOCKED');
    await api().patch(url(`/admin/products/${productId}`)).set(auth(admin.token)).send({ description: 'fixed typo' }).expect(200);
    expect((await api().patch(url(`/admin/products/${productId}/archive`)).set(auth(admin.token))).body.errorCode).toBe('AUCTION_IN_PROGRESS');
  });

  it('validates money inputs, reserve and currency', async () => {
    const cat = await makeCategory(admin.token);
    const base = { name: 'Thing', description: 'd', categoryId: cat.id, condition: 'NEW', startingPrice: '100.00', minimumIncrement: '10.00' };
    const post = (b: object) => api().post(url('/admin/products')).set(auth(admin.token)).send({ ...base, ...b });
    expect((await post({ startingPrice: '10.555' })).status).toBe(400);
    expect((await post({ startingPrice: 100 })).status).toBe(400);
    expect((await post({ reservePrice: '50.00' })).status).toBe(400);
    expect((await post({ currency: 'USD' })).status).toBe(400);
    expect((await post({ reservePrice: '500.00' })).status).toBe(201);
  });
});
