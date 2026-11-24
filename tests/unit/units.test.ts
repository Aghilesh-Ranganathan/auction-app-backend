import express from 'express';
import request from 'supertest';
import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { makeLimiter } from '../../src/common/middleware/rateLimit';
import { BID_INPUT, D, MONEY_INPUT, money } from '../../src/common/utils/money';
import { pageMeta } from '../../src/common/utils/pagination';
import { slugify, uniqueSlug } from '../../src/common/utils/slug';
import { normalizePhone } from '../../src/modules/auth/auth.validation';
import { minimumNextBid } from '../../src/modules/auctions/auctions.view';
import { sniffImage } from '../../src/modules/storage/storage';

describe('money', () => {
  it('uses exact decimal arithmetic (no float drift)', () => {
    expect(D('0.1').plus(D('0.2')).toFixed(2)).toBe('0.30');
    expect(D('12500.00').plus(D('100.00')).toFixed(2)).toBe('12600.00');
    expect(money(D('5'))).toBe('5.00');
    expect(money(null)).toBeNull();
  });
  it('bid input requires exactly two decimals', () => {
    for (const ok of ['1.00', '12500.00', '0.01']) expect(BID_INPUT.test(ok)).toBe(true);
    for (const bad of ['1', '1.0', '1.001', '-1.00', '1e3', ' 1.00', '12345678901.00', '']) expect(BID_INPUT.test(bad)).toBe(false);
  });
  it('admin amounts allow up to two decimals', () => {
    for (const ok of ['1', '1.5', '10.25']) expect(MONEY_INPUT.test(ok)).toBe(true);
    for (const bad of ['1.255', '-3', 'abc', '']) expect(MONEY_INPUT.test(bad)).toBe(false);
  });
});

describe('minimumNextBid', () => {
  const base = { minimumIncrement: D('100.00'), startingPrice: D('1000.00') };
  it('is the starting price when there are no bids', () => {
    expect(minimumNextBid({ ...base, currentHighestBid: null }).toFixed(2)).toBe('1000.00');
  });
  it('is highest bid + increment otherwise', () => {
    expect(minimumNextBid({ ...base, currentHighestBid: D('12500.00') }).toFixed(2)).toBe('12600.00');
  });
});

describe('phone normalisation', () => {
  it('produces E.164 from common formats', () => {
    expect(normalizePhone('98765 43210')).toBe('+919876543210');
    expect(normalizePhone('098765-43210')).toBe('+919876543210');
    expect(normalizePhone('+1 (415) 555-0100')).toBe('+14155550100');
    expect(normalizePhone('+91 98765 43210')).toBe(normalizePhone('9876543210'));
  });
});

describe('slugs and pagination', () => {
  it('slugifies', () => {
    expect(slugify('Home Appliances!')).toBe('home-appliances');
    expect(slugify('  --  ')).toBe('item');
    expect(uniqueSlug('Phone')).toMatch(/^phone-[0-9a-f]{6}$/);
    expect(uniqueSlug('Phone')).not.toBe(uniqueSlug('Phone'));
  });
  it('computes page meta', () => {
    expect(pageMeta({ page: 2, limit: 20 }, 41)).toEqual({ page: 2, limit: 20, total: 41, totalPages: 3 });
    expect(pageMeta({ page: 1, limit: 20 }, 0).totalPages).toBe(1);
  });
});

describe('image sniffing', () => {
  it('detects by magic bytes, not by name', () => {
    expect(sniffImage(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]))).toBe('jpg');
    expect(sniffImage(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]))).toBe('png');
    expect(sniffImage(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)]))).toBe('webp');
    expect(sniffImage(Buffer.from('<svg onload=alert(1)>'))).toBeNull();
    expect(sniffImage(Buffer.alloc(0))).toBeNull();
  });
});

describe('rate limiting', () => {
  it('returns 429 with the standard error envelope once the limit is hit', async () => {
    const app = express();
    app.use(makeLimiter({ windowMs: 60_000, limit: 3, enabled: true }));
    app.get('/', (_req, res) => res.json({ ok: true }));
    for (let i = 0; i < 3; i++) await request(app).get('/').expect(200);
    const res = await request(app).get('/');
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ success: false, errorCode: 'RATE_LIMITED' });
  });
  it('keys per user when asked', async () => {
    const app = express();
    app.use((req, _res, next) => { req.user = { id: String(req.headers['x-user']), role: 'USER', status: 'ACTIVE' }; next(); });
    app.use(makeLimiter({ windowMs: 60_000, limit: 1, perUser: true, enabled: true }));
    app.get('/', (_req, res) => res.json({ ok: true }));
    await request(app).get('/').set('x-user', 'a').expect(200);
    await request(app).get('/').set('x-user', 'b').expect(200);
    await request(app).get('/').set('x-user', 'a').expect(429);
  });
});

it('Prisma.Decimal is available for money', () => expect(Prisma.Decimal).toBeDefined());
