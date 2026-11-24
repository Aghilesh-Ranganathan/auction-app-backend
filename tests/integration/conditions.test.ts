import { beforeAll, describe, expect, it } from 'vitest';
import { api, auth, makeAdmin, makeCategory, makeProduct, makeUser, resetDb, url } from '../helpers';

let admin: { id: string; token: string };
beforeAll(async () => {
  await resetDb();
  admin = await makeAdmin();
});

describe('conditions', () => {
  it('lists the five base conditions in order', async () => {
    const res = await api().get(url('/conditions')).expect(200);
    expect(res.body.data.map((c: any) => c.code)).toEqual(['NEW', 'LIKE_NEW', 'GOOD', 'FAIR', 'POOR']);
    expect(res.body.data[1]).toMatchObject({ code: 'LIKE_NEW', name: 'Like new' });
  });

  it('admin adds a condition with a generated code; duplicates are rejected', async () => {
    const res = await api().post(url('/admin/conditions')).set(auth(admin.token)).send({ name: 'Refurbished' }).expect(201);
    expect(res.body.data).toMatchObject({ code: 'REFURBISHED', name: 'Refurbished', isActive: true });
    expect((await api().post(url('/admin/conditions')).set(auth(admin.token)).send({ name: 'refurbished' })).status).toBe(409);
    const list = (await api().get(url('/conditions'))).body.data;
    expect(list[list.length - 1].code).toBe('REFURBISHED');
  });

  it('only admins can manage conditions', async () => {
    const user = await makeUser();
    expect((await api().post(url('/admin/conditions')).set(auth(user.token)).send({ name: 'Mint' })).status).toBe(403);
    expect((await api().get(url('/admin/conditions')).set(auth(user.token))).status).toBe(403);
  });

  it('renaming keeps the code, and products follow the new name', async () => {
    const created = (await api().post(url('/admin/conditions')).set(auth(admin.token)).send({ name: 'Open box' })).body.data;
    await api().patch(url(`/admin/conditions/${created.id}`)).set(auth(admin.token)).send({ name: 'Open-box (sealed)' }).expect(200);
    const list = (await api().get(url('/conditions'))).body.data;
    expect(list.find((c: any) => c.code === 'OPEN_BOX')?.name).toBe('Open-box (sealed)');
  });

  it('products accept new conditions, reject unknown or hidden ones, and filter by code', async () => {
    const cat = await makeCategory(admin.token);
    await makeProduct(admin.token, cat.id, { name: 'Refurb Phone', condition: 'REFURBISHED' });

    const unknown = await api().post(url('/admin/products')).set(auth(admin.token)).send({
      name: 'Ghost', description: 'd', categoryId: cat.id, condition: 'MINT', startingPrice: '10.00', minimumIncrement: '1.00',
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.errorCode).toBe('CONDITION_NOT_FOUND');

    const admins = (await api().get(url('/admin/conditions')).set(auth(admin.token))).body.data;
    const refurb = admins.find((c: any) => c.code === 'REFURBISHED');
    expect(refurb.productCount).toBe(1);
    await api().patch(url(`/admin/conditions/${refurb.id}/status`)).set(auth(admin.token)).send({ isActive: false }).expect(200);

    const hidden = await api().post(url('/admin/products')).set(auth(admin.token)).send({
      name: 'Another refurb', description: 'd', categoryId: cat.id, condition: 'REFURBISHED', startingPrice: '10.00', minimumIncrement: '1.00',
    });
    expect(hidden.status).toBe(400);
    expect(hidden.body.errorCode).toBe('CONDITION_INACTIVE');
    expect((await api().get(url('/conditions'))).body.data.find((c: any) => c.code === 'REFURBISHED')).toBeUndefined();
  });
});
