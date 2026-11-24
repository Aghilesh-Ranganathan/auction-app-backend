# Online Auction Backend

Node.js + Express + TypeScript + PostgreSQL (Prisma). Admins publish products; each published product gets one
**24-hour auction**; users bid; the highest valid bidder at close wins. Domain language lives in
[`../CONTEXT.md`](../CONTEXT.md); key decisions in [`../docs/adr`](../docs/adr).

**API guide (payloads & responses for every endpoint): [`docs/API.md`](docs/API.md)** — regenerate with `npm run docs:api`. Swagger UI: `/api/docs`.

> **Frontend:** the Expo app (Android, iOS and web) that uses this API lives in
> **[auction-app-frontend](https://github.com/Aghilesh-Ranganathan/auction-app-frontend)**. When running it in a
> browser, add its dev origin (`http://localhost:8081`) to `CORS_ORIGINS`.

## Quick start

```bash
cp .env.example .env            # edit secrets
npm install
npm run db:up                   # Postgres 16 in Docker on localhost:5434
npm run db:deploy               # apply migrations   (use `npm run db:migrate` while developing)
npm run db:seed                 # admin user + the 9 base categories
npm run db:seed:sample          # optional: realistic sample users, products, auctions, bids
npm run dev                     # http://localhost:3000   docs: /api/docs
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start with reload (jobs run every minute) |
| `npm run build` / `npm start` | Compile to `dist/` and run |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit + integration + concurrency tests, 100+ (auto-creates `auction_test` DB; needs `npm run db:up`) |
| `npm run e2e` | Full flow on **two real server processes** sharing one DB, incl. the real cron tick (~1-2 min; needs `db:up`) |
| `npm run docs:api` | Regenerate `docs/API.md` from real requests against a scratch DB with sample data |
| `npm run backup` | `pg_dump` the DB to `backups/` (keeps newest 14); `scripts/restore.sh <file>` restores into a scratch DB |
| `npm run db:migrate` | Create/apply a dev migration |
| `npm run db:seed` | Seed admin (`SEED_ADMIN_*` env) and categories |
| `npm run db:seed:sample` | Load sample data (see below). `-- --reset` reloads it, `-- --clear` removes it |
| `npm run db:setup` | One shot: migrate + base seed + sample data |

Default admin after seeding: `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` from `.env` — change them.
Admins cannot be created through the API; use the seed script.

## Rules worth knowing

- **Time:** the database clock decides whether a bid is in time. Bids are rejected at `now >= ends_at` even if the job is late.
- **Money:** `NUMERIC(12,2)` / `Decimal`, sent as strings. Bids need exactly 2 decimals. Single platform currency (`PLATFORM_CURRENCY`, default INR).
- **Bidding:** `POST /auctions/:id/bids` requires an `Idempotency-Key` header. The auction row is locked (`FOR UPDATE`) for each bid. You cannot outbid yourself; admins cannot bid.
- **Finalization:** every minute, `SKIP LOCKED` batches; each auction in its own transaction; unique winner constraint as backstop. Blocked bidders' bids are skipped (ADR-0002).
- **Outcomes:** `COMPLETED` (winner), `NO_BIDS`, `RESERVE_NOT_MET`, `CANCELLED`.
- **Published products** are frozen except `description` and images. Cancelling an auction archives its product (clone to retry).
- **Public bid history** shows per-auction aliases ("Bidder 1"), never identities.
- **Auth:** 15-minute JWT access token; refresh tokens are opaque, hashed, rotated, with reuse detection. Role/status are read from the DB on every request.

## Layout

```
src/modules/<feature>/   routes (+controller handlers) · service · validation
src/jobs/                activate + finalize (node-cron)
src/modules/storage/     Storage interface (local driver; swap in S3/Cloudinary)
prisma/                  schema, migrations, seed
tests/integration/       supertest + real Postgres
docs/openapi.yaml        served at /api/docs
```

## Sample data

`npm run db:seed:sample` fills the database with a realistic demo set, built through the real services (publish, bid,
finalize, cancel) so it obeys every business rule:

- 6 users + 1 blocked user, all with password `Sample@123` (`aarav@sample.dev`, `priya@sample.dev`, ...)
- 17 products across all categories: **8 active** auctions (ending from 1.5h to 22h from now, with bid histories),
  **2 scheduled**, **3 completed** (with winners), **1 no-bids**, **1 reserve-not-met**, **1 cancelled**, **1 draft**
- Outbid / won / lost / cancelled notifications for the sample users

Safe to re-run (skips if loaded). `-- --reset` removes only sample records (users `@sample.dev`, products whose slug starts
with `sample-`) and reloads; `-- --clear` just removes them. Sample images are hot-linked from picsum.photos (needs internet).
Never run it against production.

## Image storage (local or S3)

Default is `STORAGE_DRIVER=local` (files in `UPLOAD_DIR`, served at `/uploads`). To use S3, fill these in `.env`:

```
STORAGE_DRIVER=s3
S3_BUCKET=your-bucket
S3_REGION=ap-south-1
S3_ACCESS_KEY_ID=...           # leave both keys empty to use an IAM role / default AWS credential chain
S3_SECRET_ACCESS_KEY=...
S3_PUBLIC_BASE_URL=            # optional CloudFront / custom domain
```

Notes: the app uploads objects **without ACLs** (modern buckets block them), so make the `products/` prefix publicly
readable via a bucket policy or put CloudFront in front and set `S3_PUBLIC_BASE_URL`. For S3-compatible services
(MinIO, Cloudflare R2, DigitalOcean Spaces) also set `S3_ENDPOINT` (and `S3_FORCE_PATH_STYLE=true` for MinIO).
The IAM user needs only `s3:PutObject` and `s3:DeleteObject` on `arn:aws:s3:::your-bucket/products/*`.
Invalid combinations (missing bucket, only one key) stop the server at startup with a clear message.
Image URLs are stored in the database, so switching drivers later does not rewrite existing rows.

## Backups

`scripts/backup.sh` writes a compressed logical dump (`pg_dump -Fc`); schedule it (cron/CI) in production and copy dumps
off the host. `scripts/restore.sh` restores into a *scratch* database so a restore never overwrites live data by accident.
In production prefer managed point-in-time recovery from your Postgres provider, and always run `prisma migrate deploy`
(never `migrate dev`) against production.

## Testing

- `tests/unit` — money, phone/slug helpers, image sniffing, rate limiter behaviour.
- `tests/integration` — every endpoint against real Postgres, plus concurrency (parallel bids, parallel finalizers) and an
  OpenAPI drift check that fails if a documented route does not exist.
- `scripts/e2e.sh` — fresh DB, production build, two servers, scripted user/admin journey.

## Known gaps / next steps

- No email/phone verification, password reset, or admin-creation API.
- No orphan-image cleanup for abandoned drafts. S3 driver is unit-tested with a fake client but has not been run against a real bucket.
- node-cron in-process jobs (safe across instances via DB locks); move to BullMQ if load grows.
- Polling only for live bid updates (Socket.IO / FCM are future work).
- Payments, checkout and delivery are intentionally out of scope: winning does not mark anything paid.
