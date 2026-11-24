/* Generates docs/API.md from REAL requests/responses against a scratch DB loaded with sample data.
 * Run via scripts/gen-api-docs.sh (npm run docs:api). */
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/database';

const app = createApp();
const B = '/api/v1';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);

type Res = { status: number; body: any };
type Opts = { token?: string; body?: unknown; headers?: Record<string, string>; attach?: boolean };
async function call(method: string, p: string, o: Opts = {}): Promise<Res> {
  let r: any = (request(app) as any)[method.toLowerCase()](B + p);
  if (o.token) r = r.set('Authorization', `Bearer ${o.token}`);
  for (const [k, v] of Object.entries(o.headers ?? {})) r = r.set(k, v);
  r = o.attach ? r.attach('images', PNG, 'photo1.png').attach('images', PNG, 'photo2.png') : r.send(o.body as any);
  const res = await r;
  return { status: res.status, body: res.body };
}

// ---------- rendering ----------
const shorten = (v: any, key?: string): any => {
  if (typeof v === 'string') {
    if (/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(v)) return v.slice(0, 24) + '…';
    if (key === 'refreshToken' && v.length > 20) return v.slice(0, 16) + '…';
    return v;
  }
  if (Array.isArray(v)) return v.map((x) => shorten(x));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shorten(x, k)]));
  return v;
};
let truncated = false;
const trim = (v: any): any => {
  if (Array.isArray(v)) { if (v.length > 2) truncated = true; return v.slice(0, 2).map(trim); }
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x)]));
  return v;
};
const json = (v: unknown) => { truncated = false; const s = JSON.stringify(trim(shorten(v)), null, 2); return { s, truncated }; };

type Entry = { section: string; title: string; method: string; path: string; auth: string; summary: string };
const entries: Entry[] = [];
const sectionBlocks = new Map<string, string[]>();
const seen = new Set<string>();
let n = 0;

function rec(
  meta: { section: string; title: string; method: string; path: string; auth: 'Public' | 'Public (token optional)' | 'User' | 'Admin'; desc?: string; headers?: Record<string, string>; body?: unknown; multipart?: string; note?: string; query?: string },
  res: Res,
  label?: string,
) {
  const key = meta.method + meta.path;
  const first = !seen.has(key);
  seen.add(key);
  const out = sectionBlocks.get(meta.section) ?? sectionBlocks.set(meta.section, []).get(meta.section)!;
  if (first) {
    n++;
    entries.push({ section: meta.section, title: meta.title, method: meta.method, path: meta.path, auth: meta.auth, summary: meta.desc?.split('. ')[0].replace(/\.$/, '') ?? meta.title });
    out.push(`\n### ${meta.title}\n`, `\`${meta.method} ${B}${meta.path}\`  ·  **Auth:** ${meta.auth}\n`);
    if (meta.desc) out.push(meta.desc + '\n');
    if (meta.query) out.push(`**Query parameters**\n\n${meta.query}\n`);
    const h = { ...(meta.auth === 'User' || meta.auth === 'Admin' ? { Authorization: 'Bearer <accessToken>' } : {}), ...(meta.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(meta.headers ?? {}) };
    if (Object.keys(h).length) out.push('**Headers**\n\n```http\n' + Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\n') + '\n```\n');
    if (meta.multipart) out.push(`**Body** (\`multipart/form-data\`)\n\n${meta.multipart}\n`);
    else if (meta.body !== undefined) out.push('**Body**\n\n```json\n' + json(meta.body).s + '\n```\n');
  } else if (meta.body !== undefined) {
    if (meta.headers && Object.keys(meta.headers).length) out.push('**Headers for this case**\n\n```http\n' + Object.entries(meta.headers).map(([k, v]) => `${k}: ${v}`).join('\n') + '\n```\n');
    out.push(`**Body for this case**\n\n\`\`\`json\n${json(meta.body).s}\n\`\`\`\n`);
  }
  const j = json(res.body);
  const isErr = label?.startsWith('Error');
  const detail = label ? label.replace(/^(Response — |Error: )/, '') : '';
  out.push(`**${isErr ? 'Error response' : 'Response'} \`${res.status}\`**${detail ? ' — ' + detail : ''}\n\n\`\`\`json\n${j.s}\n\`\`\`\n`);
  if (j.truncated) out.push('_Lists are shortened to 2 items here; real responses contain up to `limit` items._\n');
  if (first && meta.note) out.push(meta.note + '\n');
}
const must = (r: Res, ...codes: number[]) => { if (!codes.includes(r.status)) throw new Error(`unexpected ${r.status}: ${JSON.stringify(r.body)}`); return r; };

async function main() {
  const adminLogin = must(await call('POST', '/auth/login', { body: { email: process.env.SEED_ADMIN_EMAIL, password: process.env.SEED_ADMIN_PASSWORD } }), 200);
  const adminTok = adminLogin.body.data.accessToken as string;
  const sample = async (name: string) => must(await call('POST', '/auth/login', { body: { email: `${name}@sample.dev`, password: 'Sample@123' } }), 200).body.data.accessToken as string;
  const [aarav, priya, sneha] = [await sample('aarav'), await sample('priya'), await sample('sneha')];

  // ======================= AUTH =======================
  const email = `demo.user@example.com`;
  const reg = await call('POST', '/auth/register', { body: { name: 'Demo User', email, phone: '98765 43210', password: 'Passw0rd!' } });
  rec({ section: 'Authentication', title: 'Register', method: 'POST', path: '/auth/register', auth: 'Public', desc: 'Creates a user account. The role is always `USER`; any `role` field you send is ignored. Phone numbers are normalised to E.164 (10-digit numbers get the default country code, `+91`).', body: { name: 'Demo User', email, phone: '98765 43210', password: 'Passw0rd!' }, note: '**Rules:** name 2–100 chars; valid email (stored lowercase); phone required & unique; password 8–72 chars with at least one letter and one digit.' }, must(reg, 201));
  rec({ section: 'Authentication', title: 'Register', method: 'POST', path: '/auth/register', auth: 'Public', body: { name: 'Demo User', email, phone: '+919000011111', password: 'Passw0rd!' } }, await call('POST', '/auth/register', { body: { name: 'Demo User', email, phone: '+919000011111', password: 'Passw0rd!' } }), 'Error: email already registered');
  rec({ section: 'Authentication', title: 'Register', method: 'POST', path: '/auth/register', auth: 'Public', body: { name: 'X', email: 'not-an-email', phone: '123', password: 'short' } }, await call('POST', '/auth/register', { body: { name: 'X', email: 'not-an-email', phone: '123', password: 'short' } }), 'Error: validation failed');
  const login = must(await call('POST', '/auth/login', { body: { email, password: 'Passw0rd!' } }), 200);
  rec({ section: 'Authentication', title: 'Login', method: 'POST', path: '/auth/login', auth: 'Public', desc: 'Logs in a user **or admin** and returns a short-lived access token (15 min) and a long-lived refresh token (30 days). Send the access token as `Authorization: Bearer <accessToken>` on protected endpoints.', body: { email, password: 'Passw0rd!' } }, login);
  rec({ section: 'Authentication', title: 'Login', method: 'POST', path: '/auth/login', auth: 'Public', body: { email, password: 'wrong-password' } }, await call('POST', '/auth/login', { body: { email, password: 'wrong-password' } }), 'Error: wrong credentials');
  rec({ section: 'Authentication', title: 'Login', method: 'POST', path: '/auth/login', auth: 'Public', body: { email: 'blocked@sample.dev', password: 'Sample@123' } }, await call('POST', '/auth/login', { body: { email: 'blocked@sample.dev', password: 'Sample@123' } }), 'Error: blocked account');
  const { accessToken, refreshToken } = login.body.data;
  rec({ section: 'Authentication', title: 'Get current user', method: 'GET', path: '/auth/me', auth: 'User', desc: 'Returns the account the token belongs to.' }, must(await call('GET', '/auth/me', { token: accessToken }), 200));
  rec({ section: 'Authentication', title: 'Get current user', method: 'GET', path: '/auth/me', auth: 'User' }, await call('GET', '/auth/me'), 'Error: missing token');
  const refreshed = must(await call('POST', '/auth/refresh', { body: { refreshToken } }), 200);
  rec({ section: 'Authentication', title: 'Refresh tokens', method: 'POST', path: '/auth/refresh', auth: 'Public', desc: 'Exchanges a refresh token for a **new access token and a new refresh token**. Refresh tokens are single-use: always store the new one.', body: { refreshToken }, note: '**Reuse detection:** sending an already-used refresh token returns `REFRESH_TOKEN_REUSED` and revokes that whole login session (the user must log in again).' }, refreshed);
  rec({ section: 'Authentication', title: 'Refresh tokens', method: 'POST', path: '/auth/refresh', auth: 'Public', body: { refreshToken } }, await call('POST', '/auth/refresh', { body: { refreshToken } }), 'Error: token already used');
  const lo = must(await call('POST', '/auth/login', { body: { email, password: 'Passw0rd!' } }), 200).body.data;
  rec({ section: 'Authentication', title: 'Logout', method: 'POST', path: '/auth/logout', auth: 'User', desc: 'Revokes the login session that the given refresh token belongs to.', body: { refreshToken: lo.refreshToken } }, must(await call('POST', '/auth/logout', { token: lo.accessToken, body: { refreshToken: lo.refreshToken } }), 200));

  // ======================= USERS =======================
  rec({ section: 'My account', title: 'Get my profile', method: 'GET', path: '/users/me', auth: 'User' }, must(await call('GET', '/users/me', { token: aarav }), 200));
  rec({ section: 'My account', title: 'Update my profile', method: 'PATCH', path: '/users/me', auth: 'User', desc: 'Send any of `name`, `phone` (at least one). Email and role cannot be changed.', body: { name: 'Aarav S. Sharma' } }, must(await call('PATCH', '/users/me', { token: aarav, body: { name: 'Aarav S. Sharma' } }), 200));
  const pg = '| Name | Type | Default | Notes |\n|---|---|---|---|\n| `page` | int | 1 | |\n| `limit` | int | 20 | max 100 |';
  rec({ section: 'My account', title: 'My bid history', method: 'GET', path: '/users/me/bids', auth: 'User', desc: 'Every bid the user has placed, newest first. `isHighest` is true when this bid is currently the top bid on its auction.', query: pg }, must(await call('GET', '/users/me/bids?limit=2', { token: aarav }), 200));
  rec({ section: 'My account', title: 'My active auctions', method: 'GET', path: '/users/me/auctions/active', auth: 'User', desc: 'Auctions still running that the user has bid on. `myHighestBid` is the user\'s own top bid there.', query: pg }, must(await call('GET', '/users/me/auctions/active?limit=2', { token: aarav }), 200));
  let wonTok = aarav;
  for (const nm of ['priya', 'rohan', 'ananya', 'vikram', 'sneha', 'aarav']) {
    const t = await sample(nm);
    if ((await call('GET', '/users/me/auctions/won', { token: t })).body.meta.total > 0) { wonTok = t; break; }
  }
  rec({ section: 'My account', title: 'My won auctions', method: 'GET', path: '/users/me/auctions/won', auth: 'User', desc: 'Auctions the user won. `winningAmount` is the final price.', query: pg }, must(await call('GET', '/users/me/auctions/won?limit=2', { token: wonTok }), 200));
  rec({ section: 'My account', title: 'My lost auctions', method: 'GET', path: '/users/me/auctions/lost', auth: 'User', desc: 'Finished auctions the user bid on but did not win. `lostReason` is `OUTBID` or `RESERVE_NOT_MET` (nobody won because the reserve price was not reached).', query: pg }, must(await call('GET', '/users/me/auctions/lost?limit=2', { token: aarav }), 200));
  const notes = must(await call('GET', '/users/me/notifications?limit=2', { token: aarav }), 200);
  rec({ section: 'My account', title: 'My notifications', method: 'GET', path: '/users/me/notifications', auth: 'User', desc: 'In-app notifications, newest first. Types: `OUTBID`, `AUCTION_WON`, `AUCTION_LOST`, `AUCTION_CANCELLED`.', query: pg + '\n| `unread` | `true`/`false` | | `true` returns only unread |' }, notes);
  const nid = notes.body.data[0].id;
  rec({ section: 'My account', title: 'Mark a notification as read', method: 'PATCH', path: '/users/me/notifications/{id}/read', auth: 'User', desc: 'Only your own notifications; someone else\'s id returns `404`.' }, must(await call('PATCH', `/users/me/notifications/${nid}/read`, { token: aarav }), 200));

  // ======================= BROWSE =======================
  rec({ section: 'Browse (public)', title: 'List categories', method: 'GET', path: '/categories', auth: 'Public', desc: 'Active categories only.' }, must(await call('GET', '/categories'), 200));
  rec({ section: 'Browse (public)', title: 'Category details + its auctions', method: 'GET', path: '/categories/{slug}', auth: 'Public', desc: 'The category plus its currently active auctions (paginated).', query: pg + '\n| `sortBy` | `endingSoon` \\| `newest` \\| `highestBid` | `endingSoon` | |' }, must(await call('GET', '/categories/mobiles?limit=2'), 200));
  const q = '| Name | Type | Default | Notes |\n|---|---|---|---|\n| `category` | slug | | e.g. `mobiles` |\n| `search` | text | | matches name and description |\n| `status` | `ACTIVE` \\| `SCHEDULED` \\| `COMPLETED` \\| `NO_BIDS` \\| `RESERVE_NOT_MET` | `ACTIVE` | `CANCELLED` is not public |\n| `condition` | comma list | | `NEW,LIKE_NEW,GOOD,FAIR,POOR` |\n| `minPrice` / `maxPrice` | number | | applies to current bid, or starting price when no bids |\n| `sortBy` | `endingSoon` \\| `newest` \\| `highestBid` | `endingSoon` | |\n| `page` / `limit` | int | 1 / 20 | limit max 100 |';
  const list = must(await call('GET', '/auctions?category=mobiles&sortBy=endingSoon&limit=2'), 200);
  rec({ section: 'Browse (public)', title: 'List auctions', method: 'GET', path: '/auctions', auth: 'Public', desc: 'The home-screen feed. Money values are **strings** with 2 decimals. The reserve amount is never exposed — only `hasReserve` / `reserveMet`.', query: q, note: '`minimumNextBid` is what the next bid must be at least. Use `serverTime` (not the phone clock) to compute the countdown to `endsAt`.' }, list);
  rec({ section: 'Browse (public)', title: 'List auctions', method: 'GET', path: '/auctions', auth: 'Public' }, await call('GET', '/auctions?status=CANCELLED'), 'Error: invalid filter value');
  const dell = must(await call('GET', '/auctions?search=Dell'), 200).body.data[0];
  const aid = dell.id as string;
  rec({ section: 'Browse (public)', title: 'Auction details', method: 'GET', path: '/auctions/{id}', auth: 'Public (token optional)', desc: 'Everything for the product screen. Send the access token to also get `isHighestBidder` for the logged-in user. `highestBidderAlias` is an anonymous per-auction label — personal details are never shown.' }, must(await call('GET', `/auctions/${aid}`, { token: sneha }), 200));
  rec({ section: 'Browse (public)', title: 'Auction details', method: 'GET', path: '/auctions/{id}', auth: 'Public (token optional)' }, await call('GET', '/auctions/00000000-0000-0000-0000-000000000000'), 'Error: not found');
  const iphone = must(await call('GET', '/auctions?search=iPhone'), 200).body.data[0];
  rec({ section: 'Browse (public)', title: 'Bid history of an auction', method: 'GET', path: '/auctions/{id}/bids', auth: 'Public (token optional)', desc: 'Privacy-safe: bidders appear as `Bidder 1`, `Bidder 2`… (numbered by first bid, per auction). With a token, your own bids have `isMine: true`.', query: pg }, must(await call('GET', `/auctions/${iphone.id}/bids?limit=3`, { token: aarav }), 200));
  const prods = must(await call('GET', '/products?category=mobiles&limit=2'), 200);
  rec({ section: 'Browse (public)', title: 'List products', method: 'GET', path: '/products', auth: 'Public', desc: 'Published products (with or without a running auction).', query: '| Name | Type | Notes |\n|---|---|---|\n| `category` | slug | |\n| `search` | text | |\n| `condition` | comma list | |\n| `page` / `limit` | int | |' }, prods);
  rec({ section: 'Browse (public)', title: 'Product details', method: 'GET', path: '/products/{id}', auth: 'Public', desc: 'The product and, if it has one, its auction summary.' }, must(await call('GET', `/products/${prods.body.data[0].id}`), 200));

  // ======================= BIDDING =======================
  const minNext = dell.minimumNextBid as string;
  const key = 'a1b2c3d4-0001-demo-key';
  const bidDesc = 'Places a bid. **`Idempotency-Key` header is required** (8–128 chars, e.g. a UUID your app generates *once per user action*). If the request times out, retry with the **same key**: you get the original bid back (HTTP `200`, `meta.replayed: true`) instead of a duplicate. `amount` is a string with **exactly 2 decimals**.';
  const bidBody = { amount: minNext };
  const placed = must(await call('POST', `/auctions/${aid}/bids`, { token: sneha, body: bidBody, headers: { 'Idempotency-Key': key } }), 201);
  rec({ section: 'Bidding', title: 'Place a bid', method: 'POST', path: '/auctions/{id}/bids', auth: 'User', desc: bidDesc, headers: { 'Idempotency-Key': key }, body: bidBody, note: '`minimumNextBid` in the response is the lowest amount the *next* bidder may bid.' }, placed, 'Response — success (first request)');
  rec({ section: 'Bidding', title: 'Place a bid', method: 'POST', path: '/auctions/{id}/bids', auth: 'User', headers: { 'Idempotency-Key': key }, body: bidBody }, must(await call('POST', `/auctions/${aid}/bids`, { token: sneha, body: bidBody, headers: { 'Idempotency-Key': key } }), 200), 'Response — retry with the same key (replay)');
  const bidErr = async (label: string, token: string, body: unknown, k: string | null) =>
    rec({ section: 'Bidding', title: 'Place a bid', method: 'POST', path: '/auctions/{id}/bids', auth: 'User', headers: k ? { 'Idempotency-Key': k } : {}, body }, await call('POST', `/auctions/${aid}/bids`, { token, body, headers: k ? { 'Idempotency-Key': k } : {} }), label);
  await bidErr('Error: bid too low', priya, { amount: '38500.00' }, 'a1b2c3d4-0002-demo-key');
  await bidErr('Error: you already hold the highest bid', sneha, { amount: '39000.00' }, 'a1b2c3d4-0003-demo-key');
  await bidErr('Error: missing Idempotency-Key header', priya, { amount: '39000.00' }, null);
  await bidErr('Error: amount format (needs exactly 2 decimals)', priya, { amount: '39000' }, 'a1b2c3d4-0004-demo-key');
  await bidErr('Error: same key reused for a different amount', sneha, { amount: '45000.00' }, key);
  rec({ section: 'Bidding', title: 'Place a bid', method: 'POST', path: '/auctions/{id}/bids', auth: 'User', body: bidBody }, await call('POST', `/auctions/${aid}/bids`, { body: bidBody, headers: { 'Idempotency-Key': 'a1b2c3d4-0005-demo-key' } }), 'Error: not logged in');
  rec({ section: 'Bidding', title: 'Place a bid', method: 'POST', path: '/auctions/{id}/bids', auth: 'User', body: bidBody }, await call('POST', `/auctions/${aid}/bids`, { token: adminTok, body: bidBody, headers: { 'Idempotency-Key': 'a1b2c3d4-0006-demo-key' } }), 'Error: admins cannot bid');
  const cancelled = (await prisma.auction.findFirstOrThrow({ where: { status: 'CANCELLED' } })).id;
  rec({ section: 'Bidding', title: 'Place a bid', method: 'POST', path: '/auctions/{id}/bids', auth: 'User', body: bidBody }, await call('POST', `/auctions/${cancelled}/bids`, { token: priya, body: bidBody, headers: { 'Idempotency-Key': 'a1b2c3d4-0007-demo-key' } }), 'Error: auction cancelled');
  const done = (await prisma.auction.findFirstOrThrow({ where: { status: 'COMPLETED' } })).id;
  rec({ section: 'Bidding', title: 'Place a bid', method: 'POST', path: '/auctions/{id}/bids', auth: 'User', body: bidBody }, await call('POST', `/auctions/${done}/bids`, { token: priya, body: bidBody, headers: { 'Idempotency-Key': 'a1b2c3d4-0008-demo-key' } }), 'Error: auction already ended');

  // ======================= ADMIN =======================
  const A = (m: string, p: string, body?: unknown) => call(m, p, { token: adminTok, body });
  rec({ section: 'Admin — categories', title: 'Create category', method: 'POST', path: '/admin/categories', auth: 'Admin', desc: 'A regular user token gets `403 FORBIDDEN` on every `/admin/*` endpoint.', body: { name: 'Books', description: 'Used and collectible books' } }, must(await A('POST', '/admin/categories', { name: 'Books', description: 'Used and collectible books' }), 201));
  const cats = must(await A('GET', '/admin/categories'), 200);
  const books = cats.body.data.find((c: any) => c.slug === 'books');
  rec({ section: 'Admin — categories', title: 'List all categories', method: 'GET', path: '/admin/categories', auth: 'Admin', desc: 'Includes inactive ones and the number of products in each.' }, cats);
  rec({ section: 'Admin — categories', title: 'Update category', method: 'PATCH', path: '/admin/categories/{id}', auth: 'Admin', desc: 'Any of `name`, `description`, `imageUrl`. Renaming changes the slug.', body: { description: 'Used, rare and collectible books' } }, must(await A('PATCH', `/admin/categories/${books.id}`, { description: 'Used, rare and collectible books' }), 200));
  rec({ section: 'Admin — categories', title: 'Activate / deactivate category', method: 'PATCH', path: '/admin/categories/{id}/status', auth: 'Admin', desc: 'Inactive categories disappear from public lists and cannot receive new products. Categories are never deleted.', body: { isActive: false } }, must(await A('PATCH', `/admin/categories/${books.id}/status`, { isActive: false }), 200));
  rec({ section: 'Admin — categories', title: 'Activate / deactivate category', method: 'PATCH', path: '/admin/categories/{id}/status', auth: 'Admin' }, await call('GET', '/admin/categories', { token: aarav }), 'Error: a normal user calling any admin endpoint (here GET /admin/categories)');
  const mobiles = cats.body.data.find((c: any) => c.slug === 'mobiles');

  const prodBody = { name: 'Google Pixel 7 Pro', description: '128GB, obsidian. Excellent condition with box.', categoryId: mobiles.id, condition: 'LIKE_NEW', startingPrice: '30000.00', minimumIncrement: '500.00', reservePrice: '34000.00', currency: 'INR' };
  const prod = must(await A('POST', '/admin/products', prodBody), 201);
  const pid = prod.body.data.id as string;
  rec({ section: 'Admin — products', title: 'Create product (draft)', method: 'POST', path: '/admin/products', auth: 'Admin', desc: 'Creates a **draft**. The auction terms (starting price, increment, optional reserve, currency) are set here and **frozen when published**.', body: prodBody, note: '**Rules:** amounts are strings with ≤ 2 decimals and > 0; `reservePrice` ≥ `startingPrice`; only `INR` is accepted; `condition` is one of `NEW, LIKE_NEW, GOOD, FAIR, POOR`; category must exist and be active.' }, prod);
  rec({ section: 'Admin — products', title: 'Create product (draft)', method: 'POST', path: '/admin/products', auth: 'Admin', body: { ...prodBody, reservePrice: '100.00', startingPrice: '30000.00' } }, await A('POST', '/admin/products', { ...prodBody, reservePrice: '100.00' }), 'Error: reserve below starting price');
  rec({ section: 'Admin — products', title: 'List products', method: 'GET', path: '/admin/products', auth: 'Admin', desc: 'All products in every status.', query: '| Name | Type | Notes |\n|---|---|---|\n| `status` | `DRAFT` \\| `PUBLISHED` \\| `ARCHIVED` | |\n| `categoryId` | uuid | |\n| `search` | text | by name |\n| `page` / `limit` | int | |' }, must(await A('GET', '/admin/products?status=DRAFT&limit=2'), 200));
  rec({ section: 'Admin — products', title: 'Get product', method: 'GET', path: '/admin/products/{id}', auth: 'Admin' }, must(await A('GET', `/admin/products/${pid}`), 200));
  rec({ section: 'Admin — products', title: 'Update product', method: 'PATCH', path: '/admin/products/{id}', auth: 'Admin', desc: 'Draft: any field from *Create product*. Published: **only `description`** can change (other fields return `PRODUCT_FIELD_LOCKED`). Archived: not editable.', body: { description: '128GB, obsidian. Excellent condition, box and cable included.' } }, must(await A('PATCH', `/admin/products/${pid}`, { description: '128GB, obsidian. Excellent condition, box and cable included.' }), 200));
  const noImgPid = must(await A('POST', '/admin/products', { ...prodBody, name: 'No image yet' }), 201).body.data.id;
  const noImgRes = await A('POST', `/admin/products/${noImgPid}/publish`, {});
  const up = must(await call('POST', `/admin/products/${pid}/images`, { token: adminTok, attach: true }), 201);
  rec({ section: 'Admin — products', title: 'Upload images', method: 'POST', path: '/admin/products/{id}/images', auth: 'Admin', desc: 'Upload one or more images in a single request. JPEG, PNG or WebP (checked by content, not file name), max **5 MB each**, max **8 per product**. Allowed on draft and published products.', multipart: '| Field | Type | Notes |\n|---|---|---|\n| `images` | file (repeat the field for several files) | JPEG / PNG / WebP |', note: 'The `imageUrl` values are what you display. Order is given by `sortOrder`.' }, up);
  rec({ section: 'Admin — products', title: 'Remove an image', method: 'DELETE', path: '/admin/products/{id}/images/{imageId}', auth: 'Admin', desc: 'A published product must always keep at least one image (`LAST_IMAGE`).' }, must(await A('DELETE', `/admin/products/${pid}/images/${up.body.data.images[1].id}`), 200));
  const startsAt = new Date(Date.now() + 2 * 3600_000).toISOString();
  rec({ section: 'Admin — products', title: 'Publish product (creates the 24-hour auction)', method: 'POST', path: '/admin/products/{id}/publish', auth: 'Admin', desc: 'Creates the auction: `endsAt = startsAt + 24h`. Without `startsAt` the auction starts **immediately** (`ACTIVE`). With a future `startsAt` it is `SCHEDULED` and opens automatically at that time.', body: { startsAt }, note: 'Omit the body (send `{}`) to start now. `startsAt` must be now or later (UTC ISO-8601). A product can only be published once.' }, must(await A('POST', `/admin/products/${pid}/publish`, { startsAt }), 201), 'Response — scheduled start');
  rec({ section: 'Admin — products', title: 'Publish product (creates the 24-hour auction)', method: 'POST', path: '/admin/products/{id}/publish', auth: 'Admin', body: {} }, noImgRes, 'Error: at least one image is required');
  const pid2 = must(await A('POST', '/admin/products', { ...prodBody, name: 'Sony Xperia 1 V' }), 201).body.data.id;
  await call('POST', `/admin/products/${pid2}/images`, { token: adminTok, attach: true });
  const pub2 = must(await A('POST', `/admin/products/${pid2}/publish`, {}), 201);
  rec({ section: 'Admin — products', title: 'Publish product (creates the 24-hour auction)', method: 'POST', path: '/admin/products/{id}/publish', auth: 'Admin', body: {} }, pub2, 'Response — start immediately');
  rec({ section: 'Admin — products', title: 'Publish product (creates the 24-hour auction)', method: 'POST', path: '/admin/products/{id}/publish', auth: 'Admin', body: {} }, await A('POST', `/admin/products/${pid2}/publish`, {}), 'Error: already published');
  rec({ section: 'Admin — products', title: 'Archive product', method: 'PATCH', path: '/admin/products/{id}/archive', auth: 'Admin', desc: 'Hides a product from the public. **Rejected while its auction is `SCHEDULED` or `ACTIVE`** — cancel the auction first.' }, await A('PATCH', `/admin/products/${pid2}/archive`), 'Error: auction still running');
  const draft = must(await A('POST', '/admin/products', { ...prodBody, name: 'Draft to delete' }), 201).body.data.id;
  rec({ section: 'Admin — products', title: 'Delete a draft product', method: 'DELETE', path: '/admin/products/{id}', auth: 'Admin', desc: 'Only drafts can be deleted (their uploaded images are removed too).' }, must(await A('DELETE', `/admin/products/${draft}`), 200));

  const aq = '| Name | Type | Notes |\n|---|---|---|\n| `status` | `SCHEDULED` \\| `ACTIVE` \\| `COMPLETED` \\| `NO_BIDS` \\| `RESERVE_NOT_MET` \\| `CANCELLED` | |\n| `search` | text | product name |\n| `page` / `limit` | int | |';
  rec({ section: 'Admin — auctions', title: 'List all auctions', method: 'GET', path: '/admin/auctions', auth: 'Admin', desc: 'Like the public list but includes every status, the reserve price, and cancellation details.', query: aq }, must(await A('GET', '/admin/auctions?status=ACTIVE&limit=2'), 200));
  rec({ section: 'Admin — auctions', title: 'Auction details', method: 'GET', path: '/admin/auctions/{id}', auth: 'Admin' }, must(await A('GET', `/admin/auctions/${iphone.id}`), 200));
  rec({ section: 'Admin — auctions', title: 'All bids of an auction', method: 'GET', path: '/admin/auctions/{id}/bids', auth: 'Admin', desc: 'Highest first, **with real bidder identities** (name, email, phone).', query: pg }, must(await A('GET', `/admin/auctions/${iphone.id}/bids?limit=2`), 200));
  rec({ section: 'Admin — auctions', title: 'Auction result', method: 'GET', path: '/admin/auctions/{id}/result', auth: 'Admin', desc: 'Winner or no-winner outcome. `skippedBids` lists bids ignored because the bidder was blocked at close.' }, must(await A('GET', `/admin/auctions/${done}/result`), 200), 'Response — completed auction with a winner');
  const nb = (await prisma.auction.findFirstOrThrow({ where: { status: 'RESERVE_NOT_MET' } })).id;
  rec({ section: 'Admin — auctions', title: 'Auction result', method: 'GET', path: '/admin/auctions/{id}/result', auth: 'Admin' }, must(await A('GET', `/admin/auctions/${nb}/result`), 200), 'Response — reserve not met (no winner)');
  rec({ section: 'Admin — auctions', title: 'Cancel an auction', method: 'POST', path: '/admin/auctions/{id}/cancel', auth: 'Admin', desc: 'Only `SCHEDULED` or `ACTIVE` auctions. **Final**: bids are kept, every bidder gets an `AUCTION_CANCELLED` notification, and the product is archived. `reason` is required (5–500 chars) and stored with the admin and time.', body: { reason: 'Item no longer available' } }, must(await A('POST', `/admin/auctions/${pub2.body.data.id}/cancel`, { reason: 'Item no longer available' }), 200));
  rec({ section: 'Admin — auctions', title: 'Cancel an auction', method: 'POST', path: '/admin/auctions/{id}/cancel', auth: 'Admin', body: { reason: 'Again please' } }, await A('POST', `/admin/auctions/${pub2.body.data.id}/cancel`, { reason: 'Again please' }), 'Error: already cancelled');
  rec({ section: 'Admin — dashboard', title: 'Dashboard summary', method: 'GET', path: '/admin/dashboard/summary', auth: 'Admin', desc: 'Live counts plus the 10 most recent bids and winners.' }, must(await A('GET', '/admin/dashboard/summary'), 200));
  const users = must(await A('GET', '/admin/users?search=vikram'), 200);
  rec({ section: 'Admin — users', title: 'List users', method: 'GET', path: '/admin/users', auth: 'Admin', query: '| Name | Type | Notes |\n|---|---|---|\n| `search` | text | name or email |\n| `status` | `ACTIVE` \\| `BLOCKED` | |\n| `page` / `limit` | int | |' }, users);
  const uid = users.body.data[0].id;
  rec({ section: 'Admin — users', title: 'User and their activity', method: 'GET', path: '/admin/users/{id}', auth: 'Admin', desc: 'Profile, last 50 bids, and auctions won.' }, must(await A('GET', `/admin/users/${uid}`), 200));
  rec({ section: 'Admin — users', title: 'Block / unblock a user', method: 'PATCH', path: '/admin/users/{id}/status', auth: 'Admin', desc: 'A blocked user cannot bid **immediately** (even with a valid token), cannot log in or refresh, and any bid they placed is skipped if they would otherwise win. Admins cannot be blocked.', body: { status: 'BLOCKED' } }, must(await A('PATCH', `/admin/users/${uid}/status`, { status: 'BLOCKED' }), 200));
  await A('PATCH', `/admin/users/${uid}/status`, { status: 'ACTIVE' });

  // ---------- assemble ----------
  const sections = [...new Set(entries.map((e) => e.section))];
  const toc = sections.map((s) => `- [${s}](#${s.toLowerCase().replace(/[^a-z0-9 ]+/g, '').trim().replace(/ +/g, '-')})`).join('\n');
  const table = (s: string) =>
    '| Method | Endpoint | Auth | What it does |\n|---|---|---|---|\n' +
    entries.filter((e) => e.section === s).map((e) => `| \`${e.method}\` | \`${e.path}\` | ${e.auth} | ${e.title} |`).join('\n');
  const head = `# Auction API — request & response guide

Every request and response below is **real output** captured from the running API (sample data), not hand-written.
Regenerate with \`npm run docs:api\`. Interactive docs (Swagger) are at \`/api/docs\`.

**Base URL:** \`http://localhost:3000/api/v1\`

## Contents
${toc}
- [Errors & error codes](#errors--error-codes)

## Conventions

| Topic | Rule |
|---|---|
| Format | JSON in, JSON out (\`Content-Type: application/json\`) — except image upload (\`multipart/form-data\`) |
| Auth | \`Authorization: Bearer <accessToken>\`. Access token lasts 15 min; renew with \`/auth/refresh\` |
| Success envelope | \`{ "success": true, "message": "...", "data": ..., "meta": {...} }\` |
| Error envelope | \`{ "success": false, "message": "...", "errorCode": "BID_TOO_LOW", "details": {...} }\` — **switch on \`errorCode\`**, not on \`message\` |
| Money | Always a **string** with 2 decimals, e.g. \`"12500.00"\`. Never a JSON number. Currency is INR |
| Time | UTC ISO-8601, e.g. \`2026-11-20T10:00:00.000Z\`. Use \`serverTime\` from auction responses for countdowns |
| Pagination | \`?page=1&limit=20\` (max 100). Lists return \`meta: { page, limit, total, totalPages }\` |
| IDs | UUIDs |

### Auction lifecycle (\`status\`)
\`SCHEDULED\` → \`ACTIVE\` → one of: **\`COMPLETED\`** (has a winner) · **\`NO_BIDS\`** · **\`RESERVE_NOT_MET\`** (bids exist but below the reserve, no winner) · or **\`CANCELLED\`** (admin action, from \`SCHEDULED\`/\`ACTIVE\`).
Every auction lasts exactly 24 hours. The server rejects bids at the end time even if the status has not flipped yet.

### Key auction fields
| Field | Meaning |
|---|---|
| \`currentHighestBid\` | Top bid so far, or \`null\` when there are no bids |
| \`minimumNextBid\` | Lowest amount the next bid may be (starting price, or highest + increment). \`null\` once the auction is closed |
| \`hasReserve\` / \`reserveMet\` | Whether a hidden reserve price exists, and whether bids reached it. The amount itself is never public |
| \`bidCount\` | Number of accepted bids |
| \`highestBidderAlias\` / \`isHighestBidder\` | Anonymous label like \`Bidder 2\`; \`isHighestBidder\` needs the token |
| \`serverTime\` | Server clock when the response was built |

## Quick reference
${sections.map((s) => `\n**${s}**\n\n${table(s)}`).join('\n')}

---
`;
  const errors = `
## Errors & error codes

Every error uses the same envelope. HTTP status tells the category; \`errorCode\` tells exactly what happened.

| HTTP | errorCode | When |
|---|---|---|
| 400 | \`VALIDATION_ERROR\` | Body/query/path failed validation. \`details\` lists \`{ path, message }\` per field |
| 400 | \`IDEMPOTENCY_KEY_REQUIRED\` | Bid sent without the \`Idempotency-Key\` header |
| 400 | \`CATEGORY_INACTIVE\` / \`CATEGORY_NOT_FOUND\` | Product uses an inactive / unknown category |
| 400 | \`IMAGES_REQUIRED\` / \`TOO_MANY_IMAGES\` / \`NO_FILES\` | Publish without images, > 8 images, or empty upload |
| 400 | \`INVALID_START\` / \`INVALID_RESERVE\` / \`INVALID_CURRENCY\` | Bad publish time, reserve below start price, currency other than INR |
| 401 | \`UNAUTHENTICATED\` / \`INVALID_TOKEN\` | Missing, expired or invalid access token → refresh or log in |
| 401 | \`INVALID_CREDENTIALS\` | Wrong email or password |
| 401 | \`INVALID_REFRESH_TOKEN\` / \`REFRESH_TOKEN_REUSED\` | Refresh token unknown/expired, or already used (session revoked) |
| 403 | \`FORBIDDEN\` | Logged in but not allowed (e.g. a user calling an \`/admin\` endpoint) |
| 403 | \`USER_BLOCKED\` | Account is blocked |
| 403 | \`ADMIN_CANNOT_BID\` | Admin accounts cannot bid |
| 403 | \`CANNOT_BLOCK_ADMIN\` | Admins cannot be blocked |
| 404 | \`NOT_FOUND\` | Resource (or route) does not exist |
| 409 | \`EMAIL_TAKEN\` / \`PHONE_TAKEN\` / \`CATEGORY_EXISTS\` | Duplicate |
| 409 | \`ALREADY_HIGHEST_BIDDER\` | You already hold the top bid; wait until someone outbids you |
| 409 | \`AUCTION_ENDED\` / \`AUCTION_NOT_STARTED\` / \`AUCTION_CANCELLED\` | Auction is not open for bidding |
| 409 | \`IDEMPOTENCY_KEY_REUSED\` | Same \`Idempotency-Key\` used for a different amount or auction |
| 409 | \`PRODUCT_NOT_DRAFT\` / \`PRODUCT_ARCHIVED\` / \`PRODUCT_FIELD_LOCKED\` / \`LAST_IMAGE\` | Product state does not allow this change |
| 409 | \`AUCTION_IN_PROGRESS\` / \`AUCTION_NOT_CANCELLABLE\` | Cannot archive a running auction / cancel a finished one |
| 413 / 415 | \`UPLOAD_ERROR\` / \`UNSUPPORTED_IMAGE\` | Image larger than 5 MB / not a real JPEG, PNG or WebP |
| 422 | \`BID_TOO_LOW\` | Below \`minimumNextBid\`. \`details.minimumNextBid\` tells you the minimum |
| 422 | \`BID_TOO_HIGH\` | Over 100× the current price (typo guard). \`details.maximumBid\` |
| 429 | \`RATE_LIMITED\` | Too many requests (login/register: 30 per 15 min per IP; bids: 10 per minute per user) |
| 500 | \`INTERNAL_ERROR\` | Unexpected server error |

### Typical bid flow for the mobile app
1. \`GET /auctions/{id}\` → show \`currentHighestBid\`, \`minimumNextBid\`, countdown from \`endsAt\` and \`serverTime\`.
2. Generate **one** UUID for this bid attempt. \`POST /auctions/{id}/bids\` with \`{ "amount": minimumNextBid or higher }\` and that UUID as \`Idempotency-Key\`.
3. Network error / timeout? **Retry with the same UUID** — never a new one. \`200 replayed: true\` means it had already gone through.
4. \`422 BID_TOO_LOW\` → refresh the auction and show the new \`details.minimumNextBid\`.
5. Poll \`GET /auctions/{id}\` (and \`/users/me/notifications\`) to see outbids and the final result.
`;
  const sectionedBody = sections.map((s) => `\n## ${s}\n${sectionBlocks.get(s)!.join('\n')}`).join('\n');
  fs.writeFileSync(path.resolve(__dirname, '../docs/API.md'), head + sectionedBody + '\n---\n' + errors);
  console.log(`Wrote docs/API.md — ${entries.length} endpoints documented`);
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
