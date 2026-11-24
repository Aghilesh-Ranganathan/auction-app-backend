/**
 * Loads realistic sample data so the app has something to show.
 *
 *   npm run db:seed:sample            load sample data (safe to re-run: skips if already loaded)
 *   npm run db:seed:sample -- --reset remove previously loaded sample data, then load it again
 *   npm run db:seed:sample -- --clear remove sample data only
 *
 * Everything goes through the real services (publish, place bid, finalize, cancel), so the data obeys the same rules
 * as production data: 24h auctions, valid bid increments, one winner per auction, notifications, etc.
 * Only records marked as sample are touched on reset: users @sample.dev and products whose slug starts with "sample-".
 */
import bcrypt from 'bcrypt';
import { Prisma, PrismaClient } from '@prisma/client';
import { adminService } from '../src/modules/admin/admin.service';
import { finalizeAuction } from '../src/modules/auctions/auctions.finalize';
import { bidsService } from '../src/modules/bids/bids.service';
import { productsService } from '../src/modules/products/products.service';
import { seedBase, slugify } from './seed';

const prisma = new PrismaClient();
const HOUR = 3_600_000;
const SAMPLE_PASSWORD = 'Sample@123';
const SAMPLE_DOMAIN = '@sample.dev';

const USERS = [
  { name: 'Aarav Sharma', phone: '+919800000101' },
  { name: 'Priya Nair', phone: '+919800000102' },
  { name: 'Rohan Mehta', phone: '+919800000103' },
  { name: 'Ananya Iyer', phone: '+919800000104' },
  { name: 'Vikram Singh', phone: '+919800000105' },
  { name: 'Sneha Reddy', phone: '+919800000106' },
];
const BLOCKED_USER = { name: 'Blocked Example', phone: '+919800000199', email: `blocked${SAMPLE_DOMAIN}` };

const img = (seed: string, n = 3) => Array.from({ length: n }, (_, i) => `https://picsum.photos/seed/${seed}-${i}/800/600`);

type Plan = {
  name: string;
  category: string;
  condition: 'NEW' | 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'POOR';
  description: string;
  start: number; // starting price
  inc: number; // minimum increment
  reserve?: number;
  // Scenario drives the lifecycle state the product ends up in.
  scenario:
    | { kind: 'active'; hoursLeft: number; bids: number }
    | { kind: 'scheduled'; startsInHours: number }
    | { kind: 'completed'; bids: number }
    | { kind: 'no_bids' }
    | { kind: 'reserve_not_met'; bids: number }
    | { kind: 'cancelled'; bids: number }
    | { kind: 'draft' };
};

const PLANS: Plan[] = [
  { name: 'iPhone 13 128GB Midnight', category: 'Mobiles', condition: 'LIKE_NEW', description: 'Single owner, battery health 94%, original box and charger included. No scratches.', start: 32000, inc: 500, reserve: 36000, scenario: { kind: 'active', hoursLeft: 3, bids: 7 } },
  { name: 'Samsung Galaxy S22 Ultra', category: 'Mobiles', condition: 'GOOD', description: '256GB, phantom black. Minor wear on frame, screen perfect. Includes S-Pen.', start: 28000, inc: 500, scenario: { kind: 'active', hoursLeft: 11, bids: 4 } },
  { name: 'MacBook Air M1 8/256', category: 'Laptops', condition: 'LIKE_NEW', description: '2021 model in space grey. 62 battery cycles. Comes with MagSafe-style USB-C charger.', start: 45000, inc: 1000, reserve: 52000, scenario: { kind: 'active', hoursLeft: 6, bids: 9 } },
  { name: 'Dell XPS 13 (i7, 16GB)', category: 'Laptops', condition: 'GOOD', description: 'Great for travel. 512GB SSD, small dent on lid corner, everything works.', start: 38000, inc: 1000, scenario: { kind: 'active', hoursLeft: 20, bids: 0 } },
  { name: 'Sony WH-1000XM4 Headphones', category: 'Electronics', condition: 'NEW', description: 'Sealed box, bought as a gift and never used. 1-year brand warranty remaining.', start: 12000, inc: 250, scenario: { kind: 'active', hoursLeft: 1.5, bids: 5 } },
  { name: 'Royal Enfield Classic 350 (2019)', category: 'Vehicles', condition: 'GOOD', description: '18,400 km, single owner, all service records, new tyres. Papers clear.', start: 95000, inc: 2000, reserve: 110000, scenario: { kind: 'active', hoursLeft: 15, bids: 6 } },
  { name: 'Levi\'s Leather Jacket (M)', category: 'Fashion', condition: 'LIKE_NEW', description: 'Genuine leather, worn twice. Size M, black.', start: 3500, inc: 100, scenario: { kind: 'active', hoursLeft: 9, bids: 3 } },
  { name: 'LG 260L Double-Door Refrigerator', category: 'Home Appliances', condition: 'FAIR', description: '5 years old, cooling excellent, a few cosmetic scratches. Pickup only.', start: 9000, inc: 250, scenario: { kind: 'active', hoursLeft: 22, bids: 2 } },
  { name: 'Teak Wood 6-Seater Dining Set', category: 'Furniture', condition: 'GOOD', description: 'Solid teak table with six cushioned chairs. Minor polish wear on the top.', start: 18000, inc: 500, scenario: { kind: 'scheduled', startsInHours: 3 } },
  { name: 'Yonex Astrox 88D Badminton Racquet', category: 'Sports', condition: 'NEW', description: 'Brand new with cover, unstrung. Authentic, purchase invoice available.', start: 6500, inc: 150, scenario: { kind: 'scheduled', startsInHours: 20 } },
  { name: 'Canon EOS 200D Camera Kit', category: 'Electronics', condition: 'GOOD', description: '18-55mm lens, 2 batteries, 32GB card, bag. ~9,000 shutter count.', start: 24000, inc: 500, scenario: { kind: 'completed', bids: 6 } },
  { name: 'OnePlus 11 5G 16/256', category: 'Mobiles', condition: 'LIKE_NEW', description: 'Titan black, bought 6 months ago, with box and 100W charger.', start: 30000, inc: 500, scenario: { kind: 'completed', bids: 4 } },
  { name: 'Ergonomic Office Chair', category: 'Furniture', condition: 'FAIR', description: 'Mesh back, adjustable arms and lumbar support. Gas lift needs replacing soon.', start: 2500, inc: 100, scenario: { kind: 'completed', bids: 3 } },
  { name: 'Vintage Film Camera Collection', category: 'Other', condition: 'POOR', description: 'Lot of three untested film cameras, sold as-is for parts or collectors.', start: 1500, inc: 100, scenario: { kind: 'no_bids' } },
  { name: 'Gaming PC RTX 3060 / Ryzen 5', category: 'Electronics', condition: 'GOOD', description: 'Custom build, 16GB RAM, 1TB NVMe. Runs all current games at 1080p high.', start: 42000, inc: 1000, reserve: 65000, scenario: { kind: 'reserve_not_met', bids: 4 } },
  { name: 'Hero Splendor Plus (2021)', category: 'Vehicles', condition: 'FAIR', description: 'Seller withdrew this listing after a documentation issue.', start: 40000, inc: 1000, scenario: { kind: 'cancelled', bids: 3 } },
  { name: 'Standing Desk (Electric)', category: 'Furniture', condition: 'NEW', description: 'Dual motor, 120x60cm bamboo top. Draft listing, photos still being added.', start: 15000, inc: 500, scenario: { kind: 'draft' } },
];

async function clearSample() {
  const users = await prisma.user.findMany({ where: { email: { endsWith: SAMPLE_DOMAIN } }, select: { id: true } });
  const products = await prisma.product.findMany({ where: { slug: { startsWith: 'sample-' } }, select: { id: true } });
  const userIds = users.map((u) => u.id);
  const auctions = await prisma.auction.findMany({ where: { productId: { in: products.map((p) => p.id) } }, select: { id: true } });
  const auctionIds = auctions.map((a) => a.id);
  await prisma.$transaction([
    prisma.notification.deleteMany({ where: { userId: { in: userIds } } }),
    prisma.auctionWinner.deleteMany({ where: { auctionId: { in: auctionIds } } }),
    prisma.bid.deleteMany({ where: { auctionId: { in: auctionIds } } }),
    prisma.auction.deleteMany({ where: { id: { in: auctionIds } } }),
    prisma.productImage.deleteMany({ where: { productId: { in: products.map((p) => p.id) } } }),
    prisma.product.deleteMany({ where: { id: { in: products.map((p) => p.id) } } }),
    prisma.refreshSession.deleteMany({ where: { userId: { in: userIds } } }),
    prisma.user.deleteMany({ where: { id: { in: userIds } } }),
  ]);
  return { users: users.length, products: products.length };
}

/** Moves an auction's window (keeping it exactly 24h) and spreads its bids across the time that has elapsed. */
async function placeInTime(auctionId: string, startsAt: Date) {
  const endsAt = new Date(startsAt.getTime() + 24 * HOUR);
  await prisma.auction.update({ where: { id: auctionId }, data: { startsAt, endsAt } });
  const bids = await prisma.bid.findMany({ where: { auctionId }, orderBy: { createdAt: 'asc' } });
  const upTo = Math.min(Date.now(), endsAt.getTime() - 60_000);
  const span = Math.max(upTo - startsAt.getTime(), 0);
  for (const [i, b] of bids.entries())
    await prisma.bid.update({ where: { id: b.id }, data: { createdAt: new Date(startsAt.getTime() + (span * (i + 1)) / (bids.length + 1)) } });
}

let keyN = 0;
async function placeBids(auctionId: string, userIds: string[], count: number, start: number, inc: number, offset: number) {
  let amount = new Prisma.Decimal(start);
  for (let i = 0; i < count; i++) {
    // Rotate bidders; the real service enforces "cannot outbid yourself", so never repeat consecutively.
    const userId = userIds[(offset + i) % userIds.length];
    await bidsService.place(userId, auctionId, amount.toFixed(2), `sample-${Date.now()}-${++keyN}`);
    amount = amount.plus(inc * (1 + ((i * 7 + offset) % 3))); // varied jumps, always >= one increment
  }
}

async function load() {
  const { admin } = await seedBase(prisma);
  const categories = new Map((await prisma.category.findMany()).map((c) => [c.name, c.id]));
  const passwordHash = await bcrypt.hash(SAMPLE_PASSWORD, 10);

  const users = [] as { id: string; name: string; email: string }[];
  for (const u of USERS) {
    const email = `${u.name.split(' ')[0].toLowerCase()}${SAMPLE_DOMAIN}`;
    const row = await prisma.user.create({ data: { name: u.name, email, phone: u.phone, passwordHash, role: 'USER' } });
    users.push({ id: row.id, name: u.name, email });
  }
  await prisma.user.create({ data: { name: BLOCKED_USER.name, email: BLOCKED_USER.email, phone: BLOCKED_USER.phone, passwordHash, role: 'USER', status: 'BLOCKED' } });
  const userIds = users.map((u) => u.id);

  const tally: Record<string, number> = {};
  const count = (k: string) => (tally[k] = (tally[k] ?? 0) + 1);

  for (const [idx, plan] of PLANS.entries()) {
    const product = await prisma.product.create({
      data: {
        name: plan.name,
        slug: `sample-${slugify(plan.name)}`,
        description: plan.description,
        condition: plan.condition,
        categoryId: categories.get(plan.category)!,
        createdBy: admin.id,
        startingPrice: new Prisma.Decimal(plan.start),
        minimumIncrement: new Prisma.Decimal(plan.inc),
        reservePrice: plan.reserve ? new Prisma.Decimal(plan.reserve) : null,
        currency: process.env.PLATFORM_CURRENCY ?? 'INR',
        images: { create: img(slugify(plan.name)).map((imageUrl, i) => ({ imageUrl, sortOrder: i })) },
      },
    });
    const s = plan.scenario;
    if (s.kind === 'draft') { count('draft products'); continue; }

    const startsAt = s.kind === 'scheduled' ? new Date(Date.now() + s.startsInHours * HOUR) : undefined;
    const auction = await productsService.publish(product.id, startsAt);
    const id = auction.id;

    switch (s.kind) {
      case 'scheduled':
        count('scheduled auctions');
        break;
      case 'active': {
        await placeBids(id, userIds, s.bids, plan.start, plan.inc, idx);
        await placeInTime(id, new Date(Date.now() - (24 - s.hoursLeft) * HOUR));
        count('active auctions');
        break;
      }
      case 'completed':
      case 'reserve_not_met':
      case 'no_bids': {
        const bids = 'bids' in s ? s.bids : 0;
        await placeBids(id, userIds, bids, plan.start, plan.inc, idx);
        await placeInTime(id, new Date(Date.now() - 26 * HOUR)); // ended 2h ago
        const outcome = await finalizeAuction(id);
        count(`${outcome} auctions`);
        break;
      }
      case 'cancelled': {
        await placeBids(id, userIds, s.bids, plan.start, plan.inc, idx);
        await placeInTime(id, new Date(Date.now() - 5 * HOUR));
        await adminService.cancelAuction(id, admin.id, 'Seller withdrew the item (sample data)');
        count('cancelled auctions');
        break;
      }
    }
  }
  return { users, tally };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has('--clear')) {
    const r = await clearSample();
    console.log(`Removed sample data: ${r.users} users, ${r.products} products (and their auctions, bids, notifications).`);
    return;
  }
  if (args.has('--reset')) {
    const r = await clearSample();
    console.log(`Removed previous sample data (${r.users} users, ${r.products} products).`);
  } else if (await prisma.user.findFirst({ where: { email: { endsWith: SAMPLE_DOMAIN } } })) {
    console.log('Sample data is already loaded. Use `npm run db:seed:sample -- --reset` to reload it.');
    return;
  }

  const { users, tally } = await load();
  console.log('\nSample data loaded:');
  for (const [k, v] of Object.entries(tally)) console.log(`  ${String(v).padStart(2)}  ${k}`);
  console.log(`\nSample users (password for all: ${SAMPLE_PASSWORD}):`);
  for (const u of users) console.log(`  ${u.email.padEnd(24)} ${u.name}`);
  console.log(`  ${BLOCKED_USER.email.padEnd(24)} ${BLOCKED_USER.name} (blocked)`);
  console.log(`\nAdmin: ${process.env.SEED_ADMIN_EMAIL ?? 'admin@example.com'} / (SEED_ADMIN_PASSWORD from .env)`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
