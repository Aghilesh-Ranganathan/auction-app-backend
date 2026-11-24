import { beforeAll, describe, expect, it } from 'vitest';
import { api, auth, makeAdmin, makeCategory, makeProduct, resetDb, url } from '../helpers';

// Smallest valid PNG / JPEG headers are enough: validation is by magic bytes.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);

let admin: { id: string; token: string };
beforeAll(async () => {
  await resetDb();
  admin = await makeAdmin();
});

describe('product image upload', () => {
  it('accepts real images, rejects disguised files, then publishes', async () => {
    const cat = await makeCategory(admin.token);
    const pid = await makeProduct(admin.token, cat.id, {}, false);
    const bad = await api().post(url(`/admin/products/${pid}/images`)).set(auth(admin.token))
      .attach('images', Buffer.from('<script>alert(1)</script>'), { filename: 'a.png', contentType: 'image/png' });
    expect(bad.status).toBe(415);
    const good = await api().post(url(`/admin/products/${pid}/images`)).set(auth(admin.token))
      .attach('images', PNG, 'a.png').attach('images', JPG, 'b.jpg');
    expect(good.status).toBe(201);
    expect(good.body.data.images).toHaveLength(2);
    expect((await api().post(url(`/admin/products/${pid}/publish`)).set(auth(admin.token)).send({})).status).toBe(201);
  });

  it('enforces size and count limits and keeps at least one image once published', async () => {
    const cat = await makeCategory(admin.token);
    const pid = await makeProduct(admin.token, cat.id, {}, false);
    const big = await api().post(url(`/admin/products/${pid}/images`)).set(auth(admin.token))
      .attach('images', Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]), 'big.png');
    expect(big.status).toBe(413);
    for (let i = 0; i < 8; i++) await api().post(url(`/admin/products/${pid}/images`)).set(auth(admin.token)).attach('images', PNG, `${i}.png`).expect(201);
    expect((await api().post(url(`/admin/products/${pid}/images`)).set(auth(admin.token)).attach('images', PNG, 'x.png')).body.errorCode).toBe('TOO_MANY_IMAGES');

    const p2 = await makeProduct(admin.token, cat.id, {}, false);
    const up = await api().post(url(`/admin/products/${p2}/images`)).set(auth(admin.token)).attach('images', PNG, 'only.png');
    await api().post(url(`/admin/products/${p2}/publish`)).set(auth(admin.token)).send({}).expect(201);
    const res = await api().delete(url(`/admin/products/${p2}/images/${up.body.data.images[0].id}`)).set(auth(admin.token));
    expect(res.body.errorCode).toBe('LAST_IMAGE');
  });
});
