import bcrypt from 'bcrypt';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/database';

export const app = createApp();
export const api = () => request(app);
const BASE = '/api/v1';
export const url = (p: string) => BASE + p;

export async function resetDb() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE notifications, auction_winners, bids, auctions, product_images, products, categories, refresh_sessions, users RESTART IDENTITY CASCADE',
  );
  // Conditions are reference data seeded by migration: drop ones created by tests and restore the base five.
  await prisma.$executeRawUnsafe(`DELETE FROM conditions WHERE code NOT IN ('NEW', 'LIKE_NEW', 'GOOD', 'FAIR', 'POOR')`);
  await prisma.$executeRawUnsafe('UPDATE conditions SET is_active = true');
}

let n = 0;
export async function makeAdmin() {
  const email = `admin${++n}@test.dev`;
  const user = await prisma.user.create({
    data: { name: 'Admin', email, phone: `+9190000${String(n).padStart(5, '0')}`, passwordHash: await bcrypt.hash('Passw0rd!', 4), role: 'ADMIN' },
  });
  const res = await api().post(url('/auth/login')).send({ email, password: 'Passw0rd!' });
  return { id: user.id, token: res.body.data.accessToken as string };
}

export async function makeUser(name = 'User') {
  const i = ++n;
  const email = `user${i}@test.dev`;
  const reg = await api().post(url('/auth/register')).send({ name: `${name} ${i}`, email, phone: `+9180000${String(i).padStart(5, '0')}`, password: 'Passw0rd!' });
  if (reg.status !== 201) throw new Error('register failed ' + JSON.stringify(reg.body));
  const res = await api().post(url('/auth/login')).send({ email, password: 'Passw0rd!' });
  return { id: reg.body.data.id as string, email, token: res.body.data.accessToken as string, refreshToken: res.body.data.refreshToken as string };
}

export const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

export async function makeCategory(adminToken: string, name = `Cat ${++n}`) {
  const res = await api().post(url('/admin/categories')).set(auth(adminToken)).send({ name });
  if (res.status !== 201) throw new Error('category failed ' + JSON.stringify(res.body));
  return res.body.data as { id: string; slug: string };
}

export async function makeProduct(adminToken: string, categoryId: string, over: Record<string, unknown> = {}, withImage = true) {
  const res = await api().post(url('/admin/products')).set(auth(adminToken)).send({
    name: 'Test Phone', description: 'Great phone', categoryId, condition: 'GOOD',
    startingPrice: '1000.00', minimumIncrement: '100.00', ...over,
  });
  if (res.status !== 201) throw new Error('product failed ' + JSON.stringify(res.body));
  const id = res.body.data.id as string;
  if (withImage) await prisma.productImage.create({ data: { productId: id, imageUrl: 'http://x/img.jpg', sortOrder: 0 } });
  return id;
}

/** Creates a category + product and publishes it. Returns ids. */
export async function liveAuction(adminToken: string, over: Record<string, unknown> = {}, publishBody: Record<string, unknown> = {}) {
  const cat = await makeCategory(adminToken);
  const productId = await makeProduct(adminToken, cat.id, over);
  const res = await api().post(url(`/admin/products/${productId}/publish`)).set(auth(adminToken)).send(publishBody);
  if (res.status !== 201) throw new Error('publish failed ' + JSON.stringify(res.body));
  return { auctionId: res.body.data.id as string, productId, categoryId: cat.id, categorySlug: cat.slug };
}

let k = 0;
export const bid = (token: string, auctionId: string, amount: string, key = `key-${Date.now()}-${++k}-xxxx`) =>
  api().post(url(`/auctions/${auctionId}/bids`)).set(auth(token)).set('Idempotency-Key', key).send({ amount });

export const endNow = (auctionId: string) => prisma.auction.update({ where: { id: auctionId }, data: { endsAt: new Date(Date.now() - 1000) } });
