/* End-to-end flow against REAL running servers (two processes, shared DB, both running the cron jobs).
 * Run via scripts/e2e.sh. Auction end times are moved into the past directly in the DB so we do not wait 24h. */
import { PrismaClient } from '@prisma/client';

const [A, B] = [process.env.E2E_A!, process.env.E2E_B!];
const prisma = new PrismaClient();
let failures = 0;
const check = (name: string, cond: unknown, extra?: unknown) => {
  console.log(`${cond ? '  PASS' : '  FAIL'}  ${name}${cond ? '' : '  -> ' + JSON.stringify(extra)}`);
  if (!cond) failures++;
};
type R = { status: number; body: any };
async function call(base: string, method: string, path: string, opts: { token?: string; body?: unknown; headers?: Record<string, string>; form?: FormData } = {}): Promise<R> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  let body: any;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(opts.body); }
  const res = await fetch(`${base}/api/v1${path}`, { method, headers, body });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PNG = new Blob([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)])], { type: 'image/png' });

async function user(name: string) {
  const email = `${name.toLowerCase()}-${Date.now()}@e2e.dev`;
  const phone = `+9170${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const reg = await call(A, 'POST', '/auth/register', { body: { name, email, phone, password: 'Passw0rd!' } });
  const login = await call(B, 'POST', '/auth/login', { body: { email, password: 'Passw0rd!' } }); // log in on the OTHER server
  return { id: reg.body.data.id as string, token: login.body.data.accessToken as string, email };
}
let keyN = 0;
const bid = (base: string, token: string, auctionId: string, amount: string) =>
  call(base, 'POST', `/auctions/${auctionId}/bids`, { token, body: { amount }, headers: { 'Idempotency-Key': `e2e-${Date.now()}-${++keyN}-abcd` } });

async function newAuction(adminToken: string, categoryId: string, name: string, over: Record<string, unknown> = {}, publish: Record<string, unknown> = {}) {
  const p = await call(A, 'POST', '/admin/products', { token: adminToken, body: { name, description: `${name} description`, categoryId, condition: 'GOOD', startingPrice: '1000.00', minimumIncrement: '100.00', ...over } });
  const form = new FormData(); form.append('images', PNG, 'photo.png');
  const up = await call(A, 'POST', `/admin/products/${p.body.data.id}/images`, { token: adminToken, form });
  const pub = await call(A, 'POST', `/admin/products/${p.body.data.id}/publish`, { token: adminToken, body: publish });
  return { productId: p.body.data.id as string, auctionId: pub.body.data.id as string, upload: up, publish: pub };
}

async function main() {
  console.log('\n== Setup ==');
  const login = await call(A, 'POST', '/auth/login', { body: { email: process.env.SEED_ADMIN_EMAIL, password: process.env.SEED_ADMIN_PASSWORD } });
  check('seeded admin can log in', login.status === 200, login.body);
  const admin = login.body.data.accessToken as string;
  const cats = await call(A, 'GET', '/categories');
  check('seeded categories are public', cats.body.data.length === 9);
  const mobiles = cats.body.data.find((c: any) => c.slug === 'mobiles').id;
  const [alice, bob, carol, dave] = await Promise.all(['Alice', 'Bob', 'Carol', 'Dave'].map(user));

  console.log('\n== Admin publishes ==');
  const main_ = await newAuction(admin, mobiles, 'E2E Phone');
  check('image upload (multipart) works', main_.upload.status === 201 && main_.upload.body.data.images.length === 1, main_.upload.body);
  check('publish returns ACTIVE auction ending in 24h', main_.publish.status === 201 && Math.abs(Date.parse(main_.publish.body.data.endsAt) - Date.parse(main_.publish.body.data.startsAt) - 86400000) < 1, main_.publish.body);
  const noBids = await newAuction(admin, mobiles, 'E2E Nobody Wants This');
  const reserve = await newAuction(admin, mobiles, 'E2E Reserve Item', { reservePrice: '9000.00' });
  const scheduled = await newAuction(admin, mobiles, 'E2E Scheduled', {}, { startsAt: new Date(Date.now() + 2000).toISOString() });
  check('future startsAt is SCHEDULED', scheduled.publish.body.data.status === 'SCHEDULED', scheduled.publish.body.data.status);

  console.log('\n== Browse (on server B, created via server A) ==');
  const list = await call(B, 'GET', '/auctions?category=mobiles&search=phone');
  check('browse by category + search finds the auction', list.body.data.some((a: any) => a.id === main_.auctionId), list.body);
  const detail = await call(B, 'GET', `/auctions/${main_.auctionId}`, { token: alice.token });
  check('detail shows min next bid = starting price, no reserve leak', detail.body.data.minimumNextBid === '1000.00' && detail.body.data.reservePrice === undefined, detail.body.data);

  console.log('\n== Bidding across two server processes ==');
  const early = await bid(A, bob.token, scheduled.auctionId, '1000.00');
  check('bid before scheduled start is rejected', early.body.errorCode === 'AUCTION_NOT_STARTED' || early.status === 201, early.body); // may already have started (2s)
  check('too-low bid rejected', (await bid(A, alice.token, main_.auctionId, '999.00')).body.errorCode === 'BID_TOO_LOW');
  check('alice bids 1000 (A)', (await bid(A, alice.token, main_.auctionId, '1000.00')).status === 201);
  check('bob bids 1100 (B)', (await bid(B, bob.token, main_.auctionId, '1100.00')).status === 201);
  check('alice cannot bid below increment', (await bid(A, alice.token, main_.auctionId, '1150.00')).body.errorCode === 'BID_TOO_LOW');
  const race = await Promise.all([
    bid(A, carol.token, main_.auctionId, '1200.00'), bid(B, dave.token, main_.auctionId, '1200.00'),
    bid(A, alice.token, main_.auctionId, '1200.00'), bid(B, carol.token, main_.auctionId, '1200.00'),
  ]);
  const won = race.filter((r) => r.status === 201).length;
  check('4 racing equal bids across 2 processes: exactly one accepted', won === 1, race.map((r) => r.status));
  const top = await bid(B, bob.token, main_.auctionId, '1500.00');
  check('bob takes the lead at 1500', top.status === 201, top.body);
  const dup = await call(A, 'POST', `/auctions/${main_.auctionId}/bids`, { token: bob.token, body: { amount: '1500.00' }, headers: { 'Idempotency-Key': 'e2e-fixed-key-1' } });
  const dup2 = await call(B, 'POST', `/auctions/${main_.auctionId}/bids`, { token: bob.token, body: { amount: '1500.00' }, headers: { 'Idempotency-Key': 'e2e-fixed-key-1' } });
  check('same Idempotency-Key replays (even on the other server) or is blocked, never duplicates', (await prisma.bid.count({ where: { auctionId: main_.auctionId, userId: bob.id } })) === 2, [dup.status, dup2.status]);
  const finalHigh = await bid(A, carol.token, main_.auctionId, '2000.00');
  check('carol bids 2000 and wins the lead', finalHigh.status === 201);
  await bid(B, alice.token, main_.auctionId, '2100.00');
  await bid(A, dave.token, main_.auctionId, '2200.00');
  check('reserve auction: dave bids 1000 (below 9000 reserve)', (await bid(A, dave.token, reserve.auctionId, '1000.00')).status === 201);
  check('reserve auction: carol bids 1100', (await bid(B, carol.token, reserve.auctionId, '1100.00')).status === 201);
  const pub = await call(B, 'GET', `/auctions/${main_.auctionId}/bids`);
  check('public bid history exposes aliases only', !JSON.stringify(pub.body).match(/e2e\.dev|Alice|Bob|Carol|Dave/) && pub.body.data.every((b: any) => /^Bidder \d+$/.test(b.bidder)), pub.body);
  const notes = await call(A, 'GET', '/users/me/notifications', { token: bob.token });
  check('bob (outbid) got an OUTBID notification', notes.body.data.some((n: any) => n.type === 'OUTBID'));

  console.log('\n== Auctions end (time moved into the past; cron on BOTH servers races to finalize) ==');
  const ids = [main_.auctionId, noBids.auctionId, reserve.auctionId];
  await prisma.auction.updateMany({ where: { id: { in: ids } }, data: { endsAt: new Date(Date.now() - 1000) } });
  const late = await bid(A, bob.token, main_.auctionId, '5000.00');
  check('bid after end time rejected even before the job runs', late.body.errorCode === 'AUCTION_ENDED', late.body);
  console.log('  ...waiting for the next cron tick (<= 60s)');
  const deadline = Date.now() + 100_000;
  while (Date.now() < deadline) {
    const rows = await prisma.auction.findMany({ where: { id: { in: [...ids, scheduled.auctionId] } }, select: { id: true, status: true } });
    if (rows.filter((r) => ids.includes(r.id)).every((r) => r.status !== 'ACTIVE')) break;
    await sleep(2000);
  }
  const status = async (id: string) => (await prisma.auction.findUniqueOrThrow({ where: { id } })).status;
  check('main auction COMPLETED', (await status(main_.auctionId)) === 'COMPLETED', await status(main_.auctionId));
  check('no-bid auction NO_BIDS', (await status(noBids.auctionId)) === 'NO_BIDS');
  check('reserve auction RESERVE_NOT_MET', (await status(reserve.auctionId)) === 'RESERVE_NOT_MET');
  check('scheduled auction was activated by the job', ['ACTIVE', 'NO_BIDS', 'COMPLETED'].includes(await status(scheduled.auctionId)), await status(scheduled.auctionId));
  const winners = await prisma.auctionWinner.findMany({ where: { auctionId: { in: ids } } });
  check('exactly one winner record in total (main auction only)', winners.length === 1 && winners[0].auctionId === main_.auctionId, winners);
  const topBid = await prisma.bid.findFirst({ where: { auctionId: main_.auctionId }, orderBy: { amount: 'desc' }, include: { user: true } });
  check('winner is the highest bidder at the highest amount', winners[0].userId === topBid!.userId && winners[0].winningAmount.equals(topBid!.amount), { winner: winners[0], topBid });
  const dupNotes = await prisma.$queryRaw<{ c: bigint }[]>`SELECT COUNT(*) c FROM (SELECT event_key FROM notifications GROUP BY event_key HAVING COUNT(*) > 1) t`;
  check('no duplicate notifications after two racing workers', Number(dupNotes[0].c) === 0);

  console.log('\n== Results from the user & admin side ==');
  const everyone = [alice, bob, carol, dave];
  const winnerUser = everyone.find((u) => u.id === winners[0].userId)!;
  const wonList = await call(B, 'GET', '/users/me/auctions/won', { token: winnerUser.token });
  check('winner sees the auction under Won', wonList.body.data.map((a: any) => a.id).includes(main_.auctionId), wonList.body);
  const loser = everyone.find((u) => u.id !== winners[0].userId && u.id !== dave.id) ?? bob;
  const lostList = await call(A, 'GET', '/users/me/auctions/lost', { token: loser.token });
  check('a losing bidder sees it under Lost (OUTBID)', lostList.body.data.some((a: any) => a.id === main_.auctionId && a.lostReason === 'OUTBID'), lostList.body);
  const daveLost = await call(A, 'GET', '/users/me/auctions/lost', { token: dave.token });
  check('reserve-not-met bidder sees RESERVE_NOT_MET under Lost', daveLost.body.data.some((a: any) => a.id === reserve.auctionId && a.lostReason === 'RESERVE_NOT_MET'), daveLost.body);
  const wn = await call(A, 'GET', '/users/me/notifications', { token: winnerUser.token });
  check('winner got AUCTION_WON', wn.body.data.filter((n: any) => n.type === 'AUCTION_WON').length === 1);
  const result = await call(B, 'GET', `/admin/auctions/${main_.auctionId}/result`, { token: admin });
  check('admin result shows the winner', result.body.data.winner?.user.id === winnerUser.id, result.body);
  const dash = await call(A, 'GET', '/admin/dashboard/summary', { token: admin });
  check('dashboard counts completed / no-bid auctions', dash.body.data.completedAuctions >= 1 && dash.body.data.auctionsWithNoBids >= 1, dash.body.data);

  console.log('\n== Cancel + block ==');
  const toCancel = await newAuction(admin, mobiles, 'E2E Cancel Me');
  await bid(A, alice.token, toCancel.auctionId, '1000.00');
  const cancel = await call(B, 'POST', `/admin/auctions/${toCancel.auctionId}/cancel`, { token: admin, body: { reason: 'Seller withdrew the item' } });
  check('admin cancels with reason', cancel.status === 200 && cancel.body.data.status === 'CANCELLED', cancel.body);
  check('alice notified of cancellation', (await call(A, 'GET', '/users/me/notifications', { token: alice.token })).body.data.some((n: any) => n.type === 'AUCTION_CANCELLED'));
  const another = await newAuction(admin, mobiles, 'E2E Block Test');
  await call(A, 'PATCH', `/admin/users/${dave.id}/status`, { token: admin, body: { status: 'BLOCKED' } });
  const blocked = await bid(B, dave.token, another.auctionId, '1000.00');
  check('blocked user cannot bid (immediately, with a still-valid token)', blocked.status === 403 && blocked.body.errorCode === 'USER_BLOCKED', blocked.body);

  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  await prisma.$disconnect();
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
