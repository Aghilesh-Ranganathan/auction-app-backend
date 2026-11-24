# Auction API — request & response guide

Every request and response below is **real output** captured from the running API (sample data), not hand-written.
Regenerate with `npm run docs:api`. Interactive docs (Swagger) are at `/api/docs`.

**Base URL:** `http://localhost:3000/api/v1`

## Contents
- [Authentication](#authentication)
- [My account](#my-account)
- [Browse (public)](#browse-public)
- [Bidding](#bidding)
- [Admin — categories](#admin-categories)
- [Admin — products](#admin-products)
- [Admin — auctions](#admin-auctions)
- [Admin — dashboard](#admin-dashboard)
- [Admin — users](#admin-users)
- [Errors & error codes](#errors--error-codes)

## Conventions

| Topic | Rule |
|---|---|
| Format | JSON in, JSON out (`Content-Type: application/json`) — except image upload (`multipart/form-data`) |
| Auth | `Authorization: Bearer <accessToken>`. Access token lasts 15 min; renew with `/auth/refresh` |
| Success envelope | `{ "success": true, "message": "...", "data": ..., "meta": {...} }` |
| Error envelope | `{ "success": false, "message": "...", "errorCode": "BID_TOO_LOW", "details": {...} }` — **switch on `errorCode`**, not on `message` |
| Money | Always a **string** with 2 decimals, e.g. `"12500.00"`. Never a JSON number. Currency is INR |
| Time | UTC ISO-8601, e.g. `2026-11-20T10:00:00.000Z`. Use `serverTime` from auction responses for countdowns |
| Pagination | `?page=1&limit=20` (max 100). Lists return `meta: { page, limit, total, totalPages }` |
| IDs | UUIDs |

### Auction lifecycle (`status`)
`SCHEDULED` → `ACTIVE` → one of: **`COMPLETED`** (has a winner) · **`NO_BIDS`** · **`RESERVE_NOT_MET`** (bids exist but below the reserve, no winner) · or **`CANCELLED`** (admin action, from `SCHEDULED`/`ACTIVE`).
Every auction lasts exactly 24 hours. The server rejects bids at the end time even if the status has not flipped yet.

### Key auction fields
| Field | Meaning |
|---|---|
| `currentHighestBid` | Top bid so far, or `null` when there are no bids |
| `minimumNextBid` | Lowest amount the next bid may be (starting price, or highest + increment). `null` once the auction is closed |
| `hasReserve` / `reserveMet` | Whether a hidden reserve price exists, and whether bids reached it. The amount itself is never public |
| `bidCount` | Number of accepted bids |
| `highestBidderAlias` / `isHighestBidder` | Anonymous label like `Bidder 2`; `isHighestBidder` needs the token |
| `serverTime` | Server clock when the response was built |

## Quick reference

**Authentication**

| Method | Endpoint | Auth | What it does |
|---|---|---|---|
| `POST` | `/auth/register` | Public | Register |
| `POST` | `/auth/login` | Public | Login |
| `GET` | `/auth/me` | User | Get current user |
| `POST` | `/auth/refresh` | Public | Refresh tokens |
| `POST` | `/auth/logout` | User | Logout |

**My account**

| Method | Endpoint | Auth | What it does |
|---|---|---|---|
| `GET` | `/users/me` | User | Get my profile |
| `PATCH` | `/users/me` | User | Update my profile |
| `GET` | `/users/me/bids` | User | My bid history |
| `GET` | `/users/me/auctions/active` | User | My active auctions |
| `GET` | `/users/me/auctions/won` | User | My won auctions |
| `GET` | `/users/me/auctions/lost` | User | My lost auctions |
| `GET` | `/users/me/notifications` | User | My notifications |
| `PATCH` | `/users/me/notifications/{id}/read` | User | Mark a notification as read |

**Browse (public)**

| Method | Endpoint | Auth | What it does |
|---|---|---|---|
| `GET` | `/categories` | Public | List categories |
| `GET` | `/categories/{slug}` | Public | Category details + its auctions |
| `GET` | `/auctions` | Public | List auctions |
| `GET` | `/auctions/{id}` | Public (token optional) | Auction details |
| `GET` | `/auctions/{id}/bids` | Public (token optional) | Bid history of an auction |
| `GET` | `/products` | Public | List products |
| `GET` | `/products/{id}` | Public | Product details |

**Bidding**

| Method | Endpoint | Auth | What it does |
|---|---|---|---|
| `POST` | `/auctions/{id}/bids` | User | Place a bid |

**Admin — categories**

| Method | Endpoint | Auth | What it does |
|---|---|---|---|
| `POST` | `/admin/categories` | Admin | Create category |
| `GET` | `/admin/categories` | Admin | List all categories |
| `PATCH` | `/admin/categories/{id}` | Admin | Update category |
| `PATCH` | `/admin/categories/{id}/status` | Admin | Activate / deactivate category |

**Admin — products**

| Method | Endpoint | Auth | What it does |
|---|---|---|---|
| `POST` | `/admin/products` | Admin | Create product (draft) |
| `GET` | `/admin/products` | Admin | List products |
| `GET` | `/admin/products/{id}` | Admin | Get product |
| `PATCH` | `/admin/products/{id}` | Admin | Update product |
| `POST` | `/admin/products/{id}/images` | Admin | Upload images |
| `DELETE` | `/admin/products/{id}/images/{imageId}` | Admin | Remove an image |
| `POST` | `/admin/products/{id}/publish` | Admin | Publish product (creates the 24-hour auction) |
| `PATCH` | `/admin/products/{id}/archive` | Admin | Archive product |
| `DELETE` | `/admin/products/{id}` | Admin | Delete a draft product |

**Admin — auctions**

| Method | Endpoint | Auth | What it does |
|---|---|---|---|
| `GET` | `/admin/auctions` | Admin | List all auctions |
| `GET` | `/admin/auctions/{id}` | Admin | Auction details |
| `GET` | `/admin/auctions/{id}/bids` | Admin | All bids of an auction |
| `GET` | `/admin/auctions/{id}/result` | Admin | Auction result |
| `POST` | `/admin/auctions/{id}/cancel` | Admin | Cancel an auction |

**Admin — dashboard**

| Method | Endpoint | Auth | What it does |
|---|---|---|---|
| `GET` | `/admin/dashboard/summary` | Admin | Dashboard summary |

**Admin — users**

| Method | Endpoint | Auth | What it does |
|---|---|---|---|
| `GET` | `/admin/users` | Admin | List users |
| `GET` | `/admin/users/{id}` | Admin | User and their activity |
| `PATCH` | `/admin/users/{id}/status` | Admin | Block / unblock a user |

---

## Authentication

### Register

`POST /api/v1/auth/register`  ·  **Auth:** Public

Creates a user account. The role is always `USER`; any `role` field you send is ignored. Phone numbers are normalised to E.164 (10-digit numbers get the default country code, `+91`).

**Headers**

```http
Content-Type: application/json
```

**Body**

```json
{
  "name": "Demo User",
  "email": "demo.user@example.com",
  "phone": "98765 43210",
  "password": "Passw0rd!"
}
```

**Response `201`**

```json
{
  "success": true,
  "message": "Registered successfully",
  "data": {
    "id": "b7dc432f-739a-4d8e-8aaa-25513608bb05",
    "name": "Demo User",
    "email": "demo.user@example.com",
    "phone": "+919876543210",
    "role": "USER",
    "status": "ACTIVE",
    "createdAt": "2026-11-19T06:19:15.094Z"
  },
  "meta": {}
}
```

**Rules:** name 2–100 chars; valid email (stored lowercase); phone required & unique; password 8–72 chars with at least one letter and one digit.

**Body for this case**

```json
{
  "name": "Demo User",
  "email": "demo.user@example.com",
  "phone": "+919000011111",
  "password": "Passw0rd!"
}
```

**Error response `409`** — email already registered

```json
{
  "success": false,
  "message": "Email is already registered",
  "errorCode": "EMAIL_TAKEN",
  "details": {}
}
```

**Body for this case**

```json
{
  "name": "X",
  "email": "not-an-email",
  "phone": "123",
  "password": "short"
}
```

**Error response `400`** — validation failed

```json
{
  "success": false,
  "message": "Invalid request",
  "errorCode": "VALIDATION_ERROR",
  "details": [
    {
      "path": "name",
      "message": "Too small: expected string to have >=2 characters"
    },
    {
      "path": "email",
      "message": "Invalid email address"
    }
  ]
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### Login

`POST /api/v1/auth/login`  ·  **Auth:** Public

Logs in a user **or admin** and returns a short-lived access token (15 min) and a long-lived refresh token (30 days). Send the access token as `Authorization: Bearer <accessToken>` on protected endpoints.

**Headers**

```http
Content-Type: application/json
```

**Body**

```json
{
  "email": "demo.user@example.com",
  "password": "Passw0rd!"
}
```

**Response `200`**

```json
{
  "success": true,
  "message": "Logged in",
  "data": {
    "user": {
      "id": "b7dc432f-739a-4d8e-8aaa-25513608bb05",
      "name": "Demo User",
      "email": "demo.user@example.com",
      "phone": "+919876543210",
      "role": "USER",
      "status": "ACTIVE",
      "createdAt": "2026-11-19T06:19:15.094Z"
    },
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5…",
    "refreshToken": "r49jFlEcFnuDfchG…"
  },
  "meta": {}
}
```

**Body for this case**

```json
{
  "email": "demo.user@example.com",
  "password": "wrong-password"
}
```

**Error response `401`** — wrong credentials

```json
{
  "success": false,
  "message": "Invalid email or password",
  "errorCode": "INVALID_CREDENTIALS",
  "details": {}
}
```

**Body for this case**

```json
{
  "email": "blocked@sample.dev",
  "password": "Sample@123"
}
```

**Error response `403`** — blocked account

```json
{
  "success": false,
  "message": "This account is blocked",
  "errorCode": "USER_BLOCKED",
  "details": {}
}
```


### Get current user

`GET /api/v1/auth/me`  ·  **Auth:** User

Returns the account the token belongs to.

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "OK",
  "data": {
    "id": "b7dc432f-739a-4d8e-8aaa-25513608bb05",
    "name": "Demo User",
    "email": "demo.user@example.com",
    "phone": "+919876543210",
    "role": "USER",
    "status": "ACTIVE",
    "createdAt": "2026-11-19T06:19:15.094Z"
  },
  "meta": {}
}
```

**Error response `401`** — missing token

```json
{
  "success": false,
  "message": "Authentication required",
  "errorCode": "UNAUTHENTICATED",
  "details": {}
}
```


### Refresh tokens

`POST /api/v1/auth/refresh`  ·  **Auth:** Public

Exchanges a refresh token for a **new access token and a new refresh token**. Refresh tokens are single-use: always store the new one.

**Headers**

```http
Content-Type: application/json
```

**Body**

```json
{
  "refreshToken": "r49jFlEcFnuDfchG…"
}
```

**Response `200`**

```json
{
  "success": true,
  "message": "Token refreshed",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5…",
    "refreshToken": "4lp_XHtb2RZfq9Eh…"
  },
  "meta": {}
}
```

**Reuse detection:** sending an already-used refresh token returns `REFRESH_TOKEN_REUSED` and revokes that whole login session (the user must log in again).

**Body for this case**

```json
{
  "refreshToken": "r49jFlEcFnuDfchG…"
}
```

**Error response `401`** — token already used

```json
{
  "success": false,
  "message": "Refresh token was already used; please log in again",
  "errorCode": "REFRESH_TOKEN_REUSED",
  "details": {}
}
```


### Logout

`POST /api/v1/auth/logout`  ·  **Auth:** User

Revokes the login session that the given refresh token belongs to.

**Headers**

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
```

**Body**

```json
{
  "refreshToken": "8SsoHooQTjHpzNJC…"
}
```

**Response `200`**

```json
{
  "success": true,
  "message": "Logged out",
  "data": null,
  "meta": {}
}
```


## My account

### Get my profile

`GET /api/v1/users/me`  ·  **Auth:** User

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "OK",
  "data": {
    "id": "32d3a298-9ae1-4d55-a5e6-a69b86a8bcc7",
    "name": "Aarav Sharma",
    "email": "aarav@sample.dev",
    "phone": "+919800000101",
    "role": "USER",
    "status": "ACTIVE",
    "createdAt": "2026-11-19T06:19:04.540Z"
  },
  "meta": {}
}
```


### Update my profile

`PATCH /api/v1/users/me`  ·  **Auth:** User

Send any of `name`, `phone` (at least one). Email and role cannot be changed.

**Headers**

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
```

**Body**

```json
{
  "name": "Aarav S. Sharma"
}
```

**Response `200`**

```json
{
  "success": true,
  "message": "Profile updated",
  "data": {
    "id": "32d3a298-9ae1-4d55-a5e6-a69b86a8bcc7",
    "name": "Aarav S. Sharma",
    "email": "aarav@sample.dev",
    "phone": "+919800000101",
    "role": "USER",
    "status": "ACTIVE",
    "createdAt": "2026-11-19T06:19:04.540Z"
  },
  "meta": {}
}
```


### My bid history

`GET /api/v1/users/me/bids`  ·  **Auth:** User

Every bid the user has placed, newest first. `isHighest` is true when this bid is currently the top bid on its auction.

**Query parameters**

| Name | Type | Default | Notes |
|---|---|---|---|
| `page` | int | 1 | |
| `limit` | int | 20 | max 100 |

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "Bids fetched successfully",
  "data": [
    {
      "id": "6c5333ab-8a91-4579-8582-bf3ae2ea649a",
      "amount": "38000.00",
      "createdAt": "2026-11-19T03:41:35.212Z",
      "auction": {
        "id": "07be1e23-7d25-4de3-8b28-54c4067cbaa1",
        "status": "ACTIVE",
        "endsAt": "2026-11-19T09:19:05.191Z",
        "currentHighestBid": "38000.00",
        "productName": "iPhone 13 128GB Midnight"
      },
      "isHighest": true
    },
    {
      "id": "c0aa6eab-d4b1-4f08-a863-09ebc32e66bf",
      "amount": "101000.00",
      "createdAt": "2026-11-18T23:53:24.079Z",
      "auction": {
        "id": "e12416e5-581d-45d8-addf-0792b6f8cd6a",
        "status": "ACTIVE",
        "endsAt": "2026-11-19T21:19:06.933Z",
        "currentHighestBid": "115000.00",
        "productName": "Royal Enfield Classic 350 (2019)"
      },
      "isHighest": false
    }
  ],
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 9,
    "totalPages": 5
  }
}
```


### My active auctions

`GET /api/v1/users/me/auctions/active`  ·  **Auth:** User

Auctions still running that the user has bid on. `myHighestBid` is the user's own top bid there.

**Query parameters**

| Name | Type | Default | Notes |
|---|---|---|---|
| `page` | int | 1 | |
| `limit` | int | 20 | max 100 |

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "Auctions fetched successfully",
  "data": [
    {
      "id": "e12416e5-581d-45d8-addf-0792b6f8cd6a",
      "status": "ACTIVE",
      "product": {
        "id": "73563e93-660a-473e-875c-adf9d115ca4b",
        "name": "Royal Enfield Classic 350 (2019)",
        "slug": "sample-royal-enfield-classic-350-2019",
        "description": "18,400 km, single owner, all service records, new tyres. Papers clear.",
        "condition": "GOOD",
        "category": {
          "id": "f5eee5ce-904b-4e53-84ad-3c4c564a8b84",
          "name": "Vehicles",
          "slug": "vehicles"
        },
        "images": [
          {
            "id": "d3d680ec-a173-4c05-a3ce-be08e0485d16",
            "imageUrl": "https://picsum.photos/seed/royal-enfield-classic-350-2019-0/800/600",
            "sortOrder": 0
          },
          {
            "id": "9a1b631a-4ad8-4816-af89-fd908263825f",
            "imageUrl": "https://picsum.photos/seed/royal-enfield-classic-350-2019-1/800/600",
            "sortOrder": 1
          }
        ]
      },
      "currency": "INR",
      "startingPrice": "95000.00",
      "currentHighestBid": "115000.00",
      "minimumIncrement": "2000.00",
      "minimumNextBid": "117000.00",
      "bidCount": 6,
      "startsAt": "2026-11-18T21:19:06.933Z",
      "endsAt": "2026-11-19T21:19:06.933Z",
      "hasReserve": true,
      "reserveMet": true,
      "serverTime": "2026-11-19T06:19:15.790Z",
      "myHighestBid": "101000.00"
    },
    {
      "id": "68a4cfd0-9aa4-4260-b250-e9502a479868",
      "status": "ACTIVE",
      "product": {
        "id": "0f3efee1-5127-4c3f-abc7-33cba7861d84",
        "name": "Levi's Leather Jacket (M)",
        "slug": "sample-levi-s-leather-jacket-m",
        "description": "Genuine leather, worn twice. Size M, black.",
        "condition": "LIKE_NEW",
        "category": {
          "id": "3f4e38ac-d7b1-4278-b9ff-b88cf7db6f2a",
          "name": "Fashion",
          "slug": "fashion"
        },
        "images": [
          {
            "id": "35b9f7ff-ff68-4f39-8c78-a0e66da3f13f",
            "imageUrl": "https://picsum.photos/seed/levi-s-leather-jacket-m-0/800/600",
            "sortOrder": 0
          },
          {
            "id": "c77e8cae-3557-4a55-9e4f-25b44ae4fba6",
            "imageUrl": "https://picsum.photos/seed/levi-s-leather-jacket-m-1/800/600",
            "sortOrder": 1
          }
        ]
      },
      "currency": "INR",
      "startingPrice": "3500.00",
      "currentHighestBid": "3800.00",
      "minimumIncrement": "100.00",
      "minimumNextBid": "3900.00",
      "bidCount": 3,
      "startsAt": "2026-11-18T15:19:07.175Z",
      "endsAt": "2026-11-19T15:19:07.175Z",
      "hasReserve": false,
      "reserveMet": null,
      "serverTime": "2026-11-19T06:19:15.790Z",
      "myHighestBid": "3500.00"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 5,
    "totalPages": 3
  }
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### My won auctions

`GET /api/v1/users/me/auctions/won`  ·  **Auth:** User

Auctions the user won. `winningAmount` is the final price.

**Query parameters**

| Name | Type | Default | Notes |
|---|---|---|---|
| `page` | int | 1 | |
| `limit` | int | 20 | max 100 |

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "Auctions fetched successfully",
  "data": [
    {
      "id": "e8ee112e-5013-4978-bae4-270e252e7a36",
      "status": "COMPLETED",
      "product": {
        "id": "9eb48e71-40ad-4d1e-b42a-91ccda8f44db",
        "name": "Ergonomic Office Chair",
        "slug": "sample-ergonomic-office-chair",
        "description": "Mesh back, adjustable arms and lumbar support. Gas lift needs replacing soon.",
        "condition": "FAIR",
        "category": {
          "id": "0c48e499-9daf-4732-91a7-52494fbe0d94",
          "name": "Furniture",
          "slug": "furniture"
        },
        "images": [
          {
            "id": "04c6ed95-b6f9-4d07-87ee-15e7bfb6c835",
            "imageUrl": "https://picsum.photos/seed/ergonomic-office-chair-0/800/600",
            "sortOrder": 0
          },
          {
            "id": "ee1ff880-381c-4425-b249-4cda5a325579",
            "imageUrl": "https://picsum.photos/seed/ergonomic-office-chair-1/800/600",
            "sortOrder": 1
          }
        ]
      },
      "currency": "INR",
      "startingPrice": "2500.00",
      "currentHighestBid": "2800.00",
      "minimumIncrement": "100.00",
      "minimumNextBid": null,
      "bidCount": 3,
      "startsAt": "2026-11-18T04:19:08.789Z",
      "endsAt": "2026-11-19T04:19:08.789Z",
      "hasReserve": false,
      "reserveMet": null,
      "serverTime": "2026-11-19T06:19:16.516Z",
      "myHighestBid": "2800.00",
      "winningAmount": "2800.00"
    },
    {
      "id": "01f486e5-6c86-45b9-b9f8-2a9f54be7cdf",
      "status": "COMPLETED",
      "product": {
        "id": "f1d66db8-72c5-43a6-9847-94e8652b7422",
        "name": "OnePlus 11 5G 16/256",
        "slug": "sample-oneplus-11-5g-16-256",
        "description": "Titan black, bought 6 months ago, with box and 100W charger.",
        "condition": "LIKE_NEW",
        "category": {
          "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
          "name": "Mobiles",
          "slug": "mobiles"
        },
        "images": [
          {
            "id": "6d0d6a3e-f77e-48d5-a3c9-f7ba6194e2e0",
            "imageUrl": "https://picsum.photos/seed/oneplus-11-5g-16-256-0/800/600",
            "sortOrder": 0
          },
          {
            "id": "065e533a-6f96-4753-ac7a-fce378445271",
            "imageUrl": "https://picsum.photos/seed/oneplus-11-5g-16-256-1/800/600",
            "sortOrder": 1
          }
        ]
      },
      "currency": "INR",
      "startingPrice": "30000.00",
      "currentHighestBid": "33000.00",
      "minimumIncrement": "500.00",
      "minimumNextBid": null,
      "bidCount": 4,
      "startsAt": "2026-11-18T04:19:08.499Z",
      "endsAt": "2026-11-19T04:19:08.499Z",
      "hasReserve": false,
      "reserveMet": null,
      "serverTime": "2026-11-19T06:19:16.517Z",
      "myHighestBid": "33000.00",
      "winningAmount": "33000.00"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 2,
    "totalPages": 1
  }
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### My lost auctions

`GET /api/v1/users/me/auctions/lost`  ·  **Auth:** User

Finished auctions the user bid on but did not win. `lostReason` is `OUTBID` or `RESERVE_NOT_MET` (nobody won because the reserve price was not reached).

**Query parameters**

| Name | Type | Default | Notes |
|---|---|---|---|
| `page` | int | 1 | |
| `limit` | int | 20 | max 100 |

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "Auctions fetched successfully",
  "data": [
    {
      "id": "e8ee112e-5013-4978-bae4-270e252e7a36",
      "status": "COMPLETED",
      "product": {
        "id": "9eb48e71-40ad-4d1e-b42a-91ccda8f44db",
        "name": "Ergonomic Office Chair",
        "slug": "sample-ergonomic-office-chair",
        "description": "Mesh back, adjustable arms and lumbar support. Gas lift needs replacing soon.",
        "condition": "FAIR",
        "category": {
          "id": "0c48e499-9daf-4732-91a7-52494fbe0d94",
          "name": "Furniture",
          "slug": "furniture"
        },
        "images": [
          {
            "id": "04c6ed95-b6f9-4d07-87ee-15e7bfb6c835",
            "imageUrl": "https://picsum.photos/seed/ergonomic-office-chair-0/800/600",
            "sortOrder": 0
          },
          {
            "id": "ee1ff880-381c-4425-b249-4cda5a325579",
            "imageUrl": "https://picsum.photos/seed/ergonomic-office-chair-1/800/600",
            "sortOrder": 1
          }
        ]
      },
      "currency": "INR",
      "startingPrice": "2500.00",
      "currentHighestBid": "2800.00",
      "minimumIncrement": "100.00",
      "minimumNextBid": null,
      "bidCount": 3,
      "startsAt": "2026-11-18T04:19:08.789Z",
      "endsAt": "2026-11-19T04:19:08.789Z",
      "hasReserve": false,
      "reserveMet": null,
      "serverTime": "2026-11-19T06:19:16.651Z",
      "myHighestBid": "2500.00",
      "lostReason": "OUTBID"
    },
    {
      "id": "01f486e5-6c86-45b9-b9f8-2a9f54be7cdf",
      "status": "COMPLETED",
      "product": {
        "id": "f1d66db8-72c5-43a6-9847-94e8652b7422",
        "name": "OnePlus 11 5G 16/256",
        "slug": "sample-oneplus-11-5g-16-256",
        "description": "Titan black, bought 6 months ago, with box and 100W charger.",
        "condition": "LIKE_NEW",
        "category": {
          "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
          "name": "Mobiles",
          "slug": "mobiles"
        },
        "images": [
          {
            "id": "6d0d6a3e-f77e-48d5-a3c9-f7ba6194e2e0",
            "imageUrl": "https://picsum.photos/seed/oneplus-11-5g-16-256-0/800/600",
            "sortOrder": 0
          },
          {
            "id": "065e533a-6f96-4753-ac7a-fce378445271",
            "imageUrl": "https://picsum.photos/seed/oneplus-11-5g-16-256-1/800/600",
            "sortOrder": 1
          }
        ]
      },
      "currency": "INR",
      "startingPrice": "30000.00",
      "currentHighestBid": "33000.00",
      "minimumIncrement": "500.00",
      "minimumNextBid": null,
      "bidCount": 4,
      "startsAt": "2026-11-18T04:19:08.499Z",
      "endsAt": "2026-11-19T04:19:08.499Z",
      "hasReserve": false,
      "reserveMet": null,
      "serverTime": "2026-11-19T06:19:16.651Z",
      "myHighestBid": "31500.00",
      "lostReason": "OUTBID"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 3,
    "totalPages": 2
  }
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### My notifications

`GET /api/v1/users/me/notifications`  ·  **Auth:** User

In-app notifications, newest first. Types: `OUTBID`, `AUCTION_WON`, `AUCTION_LOST`, `AUCTION_CANCELLED`.

**Query parameters**

| Name | Type | Default | Notes |
|---|---|---|---|
| `page` | int | 1 | |
| `limit` | int | 20 | max 100 |
| `unread` | `true`/`false` | | `true` returns only unread |

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "Notifications fetched successfully",
  "data": [
    {
      "id": "c1eac633-42f0-467b-81ae-edfb254dc6a7",
      "type": "AUCTION_LOST",
      "title": "Auction lost",
      "message": "Another bidder won \"Ergonomic Office Chair\".",
      "data": {
        "reason": "OUTBID",
        "auctionId": "e8ee112e-5013-4978-bae4-270e252e7a36"
      },
      "readAt": null,
      "createdAt": "2026-11-19T06:19:08.857Z"
    },
    {
      "id": "575cd7f3-4039-4e6c-bceb-7302fc3eed74",
      "type": "OUTBID",
      "title": "You have been outbid",
      "message": "Someone placed a higher bid of 2600.00. Place a new bid to stay in the race.",
      "data": {
        "bidId": "46892121-64b0-453e-a0c7-07fb385e9473",
        "auctionId": "e8ee112e-5013-4978-bae4-270e252e7a36"
      },
      "readAt": null,
      "createdAt": "2026-11-19T06:19:08.737Z"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 11,
    "totalPages": 6
  }
}
```


### Mark a notification as read

`PATCH /api/v1/users/me/notifications/{id}/read`  ·  **Auth:** User

Only your own notifications; someone else's id returns `404`.

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "Notification marked as read",
  "data": {
    "id": "c1eac633-42f0-467b-81ae-edfb254dc6a7",
    "type": "AUCTION_LOST",
    "title": "Auction lost",
    "message": "Another bidder won \"Ergonomic Office Chair\".",
    "data": {
      "reason": "OUTBID",
      "auctionId": "e8ee112e-5013-4978-bae4-270e252e7a36"
    },
    "readAt": "2026-11-19T06:19:16.749Z",
    "createdAt": "2026-11-19T06:19:08.857Z"
  },
  "meta": {}
}
```


## Browse (public)

### List categories

`GET /api/v1/categories`  ·  **Auth:** Public

Active categories only.

**Response `200`**

```json
{
  "success": true,
  "message": "Categories fetched successfully",
  "data": [
    {
      "id": "5d7d8921-74af-4171-a606-7441f7584bfc",
      "name": "Electronics",
      "slug": "electronics",
      "description": null,
      "imageUrl": null
    },
    {
      "id": "3f4e38ac-d7b1-4278-b9ff-b88cf7db6f2a",
      "name": "Fashion",
      "slug": "fashion",
      "description": null,
      "imageUrl": null
    }
  ],
  "meta": {}
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### Category details + its auctions

`GET /api/v1/categories/{slug}`  ·  **Auth:** Public

The category plus its currently active auctions (paginated).

**Query parameters**

| Name | Type | Default | Notes |
|---|---|---|---|
| `page` | int | 1 | |
| `limit` | int | 20 | max 100 |
| `sortBy` | `endingSoon` \| `newest` \| `highestBid` | `endingSoon` | |

**Response `200`**

```json
{
  "success": true,
  "message": "Category fetched successfully",
  "data": {
    "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
    "name": "Mobiles",
    "slug": "mobiles",
    "description": null,
    "imageUrl": null,
    "auctions": [
      {
        "id": "07be1e23-7d25-4de3-8b28-54c4067cbaa1",
        "status": "ACTIVE",
        "product": {
          "id": "ed5e0956-06ed-427d-bc38-be926726729d",
          "name": "iPhone 13 128GB Midnight",
          "slug": "sample-iphone-13-128gb-midnight",
          "description": "Single owner, battery health 94%, original box and charger included. No scratches.",
          "condition": "LIKE_NEW",
          "category": {
            "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
            "name": "Mobiles",
            "slug": "mobiles"
          },
          "images": [
            {
              "id": "41302cb4-11eb-40b6-b25f-3e6454bcf5f8",
              "imageUrl": "https://picsum.photos/seed/iphone-13-128gb-midnight-0/800/600",
              "sortOrder": 0
            },
            {
              "id": "22e9c22c-3283-4062-9360-af51e7072bc9",
              "imageUrl": "https://picsum.photos/seed/iphone-13-128gb-midnight-1/800/600",
              "sortOrder": 1
            }
          ]
        },
        "currency": "INR",
        "startingPrice": "32000.00",
        "currentHighestBid": "38000.00",
        "minimumIncrement": "500.00",
        "minimumNextBid": "38500.00",
        "bidCount": 7,
        "startsAt": "2026-11-18T09:19:05.191Z",
        "endsAt": "2026-11-19T09:19:05.191Z",
        "hasReserve": true,
        "reserveMet": true,
        "serverTime": "2026-11-19T06:19:16.854Z"
      },
      {
        "id": "cc9b0277-1c5f-4d88-945c-90e85ce35f2f",
        "status": "ACTIVE",
        "product": {
          "id": "73583e1e-68dc-42b2-9b1e-9fb02a5757f4",
          "name": "Samsung Galaxy S22 Ultra",
          "slug": "sample-samsung-galaxy-s22-ultra",
          "description": "256GB, phantom black. Minor wear on frame, screen perfect. Includes S-Pen.",
          "condition": "GOOD",
          "category": {
            "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
            "name": "Mobiles",
            "slug": "mobiles"
          },
          "images": [
            {
              "id": "e940576f-3471-4f39-a3f6-362f80e288a8",
              "imageUrl": "https://picsum.photos/seed/samsung-galaxy-s22-ultra-0/800/600",
              "sortOrder": 0
            },
            {
              "id": "8d2df8c8-74fa-4155-8963-f9498090084a",
              "imageUrl": "https://picsum.photos/seed/samsung-galaxy-s22-ultra-1/800/600",
              "sortOrder": 1
            }
          ]
        },
        "currency": "INR",
        "startingPrice": "28000.00",
        "currentHighestBid": "31000.00",
        "minimumIncrement": "500.00",
        "minimumNextBid": "31500.00",
        "bidCount": 4,
        "startsAt": "2026-11-18T17:19:05.519Z",
        "endsAt": "2026-11-19T17:19:05.519Z",
        "hasReserve": false,
        "reserveMet": null,
        "serverTime": "2026-11-19T06:19:16.855Z"
      }
    ]
  },
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 2,
    "totalPages": 1
  }
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### List auctions

`GET /api/v1/auctions`  ·  **Auth:** Public

The home-screen feed. Money values are **strings** with 2 decimals. The reserve amount is never exposed — only `hasReserve` / `reserveMet`.

**Query parameters**

| Name | Type | Default | Notes |
|---|---|---|---|
| `category` | slug | | e.g. `mobiles` |
| `search` | text | | matches name and description |
| `status` | `ACTIVE` \| `SCHEDULED` \| `COMPLETED` \| `NO_BIDS` \| `RESERVE_NOT_MET` | `ACTIVE` | `CANCELLED` is not public |
| `condition` | comma list of codes from `GET /conditions` | | `NEW,LIKE_NEW` |
| `minPrice` / `maxPrice` | number | | applies to current bid, or starting price when no bids |
| `sortBy` | `endingSoon` \| `newest` \| `highestBid` | `endingSoon` | |
| `page` / `limit` | int | 1 / 20 | limit max 100 |

**Response `200`**

```json
{
  "success": true,
  "message": "Auctions fetched successfully",
  "data": [
    {
      "id": "07be1e23-7d25-4de3-8b28-54c4067cbaa1",
      "status": "ACTIVE",
      "product": {
        "id": "ed5e0956-06ed-427d-bc38-be926726729d",
        "name": "iPhone 13 128GB Midnight",
        "slug": "sample-iphone-13-128gb-midnight",
        "description": "Single owner, battery health 94%, original box and charger included. No scratches.",
        "condition": "LIKE_NEW",
        "category": {
          "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
          "name": "Mobiles",
          "slug": "mobiles"
        },
        "images": [
          {
            "id": "41302cb4-11eb-40b6-b25f-3e6454bcf5f8",
            "imageUrl": "https://picsum.photos/seed/iphone-13-128gb-midnight-0/800/600",
            "sortOrder": 0
          },
          {
            "id": "22e9c22c-3283-4062-9360-af51e7072bc9",
            "imageUrl": "https://picsum.photos/seed/iphone-13-128gb-midnight-1/800/600",
            "sortOrder": 1
          }
        ]
      },
      "currency": "INR",
      "startingPrice": "32000.00",
      "currentHighestBid": "38000.00",
      "minimumIncrement": "500.00",
      "minimumNextBid": "38500.00",
      "bidCount": 7,
      "startsAt": "2026-11-18T09:19:05.191Z",
      "endsAt": "2026-11-19T09:19:05.191Z",
      "hasReserve": true,
      "reserveMet": true,
      "serverTime": "2026-11-19T06:19:16.896Z"
    },
    {
      "id": "cc9b0277-1c5f-4d88-945c-90e85ce35f2f",
      "status": "ACTIVE",
      "product": {
        "id": "73583e1e-68dc-42b2-9b1e-9fb02a5757f4",
        "name": "Samsung Galaxy S22 Ultra",
        "slug": "sample-samsung-galaxy-s22-ultra",
        "description": "256GB, phantom black. Minor wear on frame, screen perfect. Includes S-Pen.",
        "condition": "GOOD",
        "category": {
          "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
          "name": "Mobiles",
          "slug": "mobiles"
        },
        "images": [
          {
            "id": "e940576f-3471-4f39-a3f6-362f80e288a8",
            "imageUrl": "https://picsum.photos/seed/samsung-galaxy-s22-ultra-0/800/600",
            "sortOrder": 0
          },
          {
            "id": "8d2df8c8-74fa-4155-8963-f9498090084a",
            "imageUrl": "https://picsum.photos/seed/samsung-galaxy-s22-ultra-1/800/600",
            "sortOrder": 1
          }
        ]
      },
      "currency": "INR",
      "startingPrice": "28000.00",
      "currentHighestBid": "31000.00",
      "minimumIncrement": "500.00",
      "minimumNextBid": "31500.00",
      "bidCount": 4,
      "startsAt": "2026-11-18T17:19:05.519Z",
      "endsAt": "2026-11-19T17:19:05.519Z",
      "hasReserve": false,
      "reserveMet": null,
      "serverTime": "2026-11-19T06:19:16.896Z"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 2,
    "totalPages": 1
  }
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._

`minimumNextBid` is what the next bid must be at least. Use `serverTime` (not the phone clock) to compute the countdown to `endsAt`.

**Error response `400`** — invalid filter value

```json
{
  "success": false,
  "message": "Invalid request",
  "errorCode": "VALIDATION_ERROR",
  "details": [
    {
      "path": "status",
      "message": "Invalid option: expected one of \"ACTIVE\"|\"SCHEDULED\"|\"COMPLETED\"|\"NO_BIDS\"|\"RESERVE_NOT_MET\""
    }
  ]
}
```


### Auction details

`GET /api/v1/auctions/{id}`  ·  **Auth:** Public (token optional)

Everything for the product screen. Send the access token to also get `isHighestBidder` for the logged-in user. `highestBidderAlias` is an anonymous per-auction label — personal details are never shown.

**Response `200`**

```json
{
  "success": true,
  "message": "Auction details fetched successfully",
  "data": {
    "id": "2ca4c275-a43b-4021-8bf8-4ded560db4d9",
    "status": "ACTIVE",
    "product": {
      "id": "7bb6408e-fb1f-408f-9659-9706cc6dd50c",
      "name": "Dell XPS 13 (i7, 16GB)",
      "slug": "sample-dell-xps-13-i7-16gb",
      "description": "Great for travel. 512GB SSD, small dent on lid corner, everything works.",
      "condition": "GOOD",
      "category": {
        "id": "badecc10-53d7-4226-93b9-5f0dae8760d1",
        "name": "Laptops",
        "slug": "laptops"
      },
      "images": [
        {
          "id": "72161124-4834-4c8a-b96b-9aa680c2369b",
          "imageUrl": "https://picsum.photos/seed/dell-xps-13-i7-16gb-0/800/600",
          "sortOrder": 0
        },
        {
          "id": "a23bd01d-4666-4026-bc12-200cacb541f4",
          "imageUrl": "https://picsum.photos/seed/dell-xps-13-i7-16gb-1/800/600",
          "sortOrder": 1
        }
      ]
    },
    "currency": "INR",
    "startingPrice": "38000.00",
    "currentHighestBid": null,
    "minimumIncrement": "1000.00",
    "minimumNextBid": "38000.00",
    "bidCount": 0,
    "startsAt": "2026-11-19T02:19:06.176Z",
    "endsAt": "2026-11-20T02:19:06.176Z",
    "hasReserve": false,
    "reserveMet": null,
    "serverTime": "2026-11-19T06:19:16.982Z",
    "highestBidderAlias": null,
    "isHighestBidder": false
  },
  "meta": {}
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._

**Error response `404`** — not found

```json
{
  "success": false,
  "message": "Auction not found",
  "errorCode": "NOT_FOUND",
  "details": {}
}
```


### Bid history of an auction

`GET /api/v1/auctions/{id}/bids`  ·  **Auth:** Public (token optional)

Privacy-safe: bidders appear as `Bidder 1`, `Bidder 2`… (numbered by first bid, per auction). With a token, your own bids have `isMine: true`.

**Query parameters**

| Name | Type | Default | Notes |
|---|---|---|---|
| `page` | int | 1 | |
| `limit` | int | 20 | max 100 |

**Response `200`**

```json
{
  "success": true,
  "message": "Bid history fetched successfully",
  "data": [
    {
      "id": "6c5333ab-8a91-4579-8582-bf3ae2ea649a",
      "amount": "38000.00",
      "createdAt": "2026-11-19T03:41:35.212Z",
      "bidder": "Bidder 1",
      "isMine": true
    },
    {
      "id": "a1e8b8e2-ef3c-45db-b50d-e82872417d61",
      "amount": "36500.00",
      "createdAt": "2026-11-19T01:04:05.209Z",
      "bidder": "Bidder 6",
      "isMine": false
    }
  ],
  "meta": {
    "page": 1,
    "limit": 3,
    "total": 7,
    "totalPages": 3
  }
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### List products

`GET /api/v1/products`  ·  **Auth:** Public

Published products (with or without a running auction).

**Query parameters**

| Name | Type | Notes |
|---|---|---|
| `category` | slug | |
| `search` | text | |
| `condition` | comma list | |
| `page` / `limit` | int | |

**Response `200`**

```json
{
  "success": true,
  "message": "Products fetched successfully",
  "data": [
    {
      "id": "f1d66db8-72c5-43a6-9847-94e8652b7422",
      "name": "OnePlus 11 5G 16/256",
      "slug": "sample-oneplus-11-5g-16-256",
      "description": "Titan black, bought 6 months ago, with box and 100W charger.",
      "condition": "LIKE_NEW",
      "status": "PUBLISHED",
      "category": {
        "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
        "name": "Mobiles",
        "slug": "mobiles"
      },
      "images": [
        {
          "id": "6d0d6a3e-f77e-48d5-a3c9-f7ba6194e2e0",
          "imageUrl": "https://picsum.photos/seed/oneplus-11-5g-16-256-0/800/600",
          "sortOrder": 0
        },
        {
          "id": "065e533a-6f96-4753-ac7a-fce378445271",
          "imageUrl": "https://picsum.photos/seed/oneplus-11-5g-16-256-1/800/600",
          "sortOrder": 1
        }
      ],
      "startingPrice": "30000.00",
      "minimumIncrement": "500.00",
      "currency": "INR",
      "auction": {
        "id": "01f486e5-6c86-45b9-b9f8-2a9f54be7cdf",
        "status": "COMPLETED",
        "startsAt": "2026-11-18T04:19:08.499Z",
        "endsAt": "2026-11-19T04:19:08.499Z",
        "currentHighestBid": "33000.00"
      },
      "createdAt": "2026-11-19T06:19:08.264Z",
      "updatedAt": "2026-11-19T06:19:08.319Z",
      "hasReserve": false
    },
    {
      "id": "73583e1e-68dc-42b2-9b1e-9fb02a5757f4",
      "name": "Samsung Galaxy S22 Ultra",
      "slug": "sample-samsung-galaxy-s22-ultra",
      "description": "256GB, phantom black. Minor wear on frame, screen perfect. Includes S-Pen.",
      "condition": "GOOD",
      "status": "PUBLISHED",
      "category": {
        "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
        "name": "Mobiles",
        "slug": "mobiles"
      },
      "images": [
        {
          "id": "e940576f-3471-4f39-a3f6-362f80e288a8",
          "imageUrl": "https://picsum.photos/seed/samsung-galaxy-s22-ultra-0/800/600",
          "sortOrder": 0
        },
        {
          "id": "8d2df8c8-74fa-4155-8963-f9498090084a",
          "imageUrl": "https://picsum.photos/seed/samsung-galaxy-s22-ultra-1/800/600",
          "sortOrder": 1
        }
      ],
      "startingPrice": "28000.00",
      "minimumIncrement": "500.00",
      "currency": "INR",
      "auction": {
        "id": "cc9b0277-1c5f-4d88-945c-90e85ce35f2f",
        "status": "ACTIVE",
        "startsAt": "2026-11-18T17:19:05.519Z",
        "endsAt": "2026-11-19T17:19:05.519Z",
        "currentHighestBid": "31000.00"
      },
      "createdAt": "2026-11-19T06:19:05.284Z",
      "updatedAt": "2026-11-19T06:19:05.341Z",
      "hasReserve": false
    }
  ],
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 3,
    "totalPages": 2
  }
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### Product details

`GET /api/v1/products/{id}`  ·  **Auth:** Public

The product and, if it has one, its auction summary.

**Response `200`**

```json
{
  "success": true,
  "message": "Product fetched successfully",
  "data": {
    "id": "f1d66db8-72c5-43a6-9847-94e8652b7422",
    "name": "OnePlus 11 5G 16/256",
    "slug": "sample-oneplus-11-5g-16-256",
    "description": "Titan black, bought 6 months ago, with box and 100W charger.",
    "condition": "LIKE_NEW",
    "status": "PUBLISHED",
    "category": {
      "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
      "name": "Mobiles",
      "slug": "mobiles"
    },
    "images": [
      {
        "id": "6d0d6a3e-f77e-48d5-a3c9-f7ba6194e2e0",
        "imageUrl": "https://picsum.photos/seed/oneplus-11-5g-16-256-0/800/600",
        "sortOrder": 0
      },
      {
        "id": "065e533a-6f96-4753-ac7a-fce378445271",
        "imageUrl": "https://picsum.photos/seed/oneplus-11-5g-16-256-1/800/600",
        "sortOrder": 1
      }
    ],
    "startingPrice": "30000.00",
    "minimumIncrement": "500.00",
    "currency": "INR",
    "auction": {
      "id": "01f486e5-6c86-45b9-b9f8-2a9f54be7cdf",
      "status": "COMPLETED",
      "product": {
        "id": "f1d66db8-72c5-43a6-9847-94e8652b7422",
        "name": "OnePlus 11 5G 16/256",
        "slug": "sample-oneplus-11-5g-16-256",
        "description": "Titan black, bought 6 months ago, with box and 100W charger.",
        "condition": "LIKE_NEW",
        "category": {
          "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
          "name": "Mobiles",
          "slug": "mobiles"
        },
        "images": [
          {
            "id": "6d0d6a3e-f77e-48d5-a3c9-f7ba6194e2e0",
            "imageUrl": "https://picsum.photos/seed/oneplus-11-5g-16-256-0/800/600",
            "sortOrder": 0
          },
          {
            "id": "065e533a-6f96-4753-ac7a-fce378445271",
            "imageUrl": "https://picsum.photos/seed/oneplus-11-5g-16-256-1/800/600",
            "sortOrder": 1
          }
        ]
      },
      "currency": "INR",
      "startingPrice": "30000.00",
      "currentHighestBid": "33000.00",
      "minimumIncrement": "500.00",
      "minimumNextBid": null,
      "bidCount": 4,
      "startsAt": "2026-11-18T04:19:08.499Z",
      "endsAt": "2026-11-19T04:19:08.499Z",
      "hasReserve": false,
      "reserveMet": null,
      "serverTime": "2026-11-19T06:19:17.174Z"
    },
    "createdAt": "2026-11-19T06:19:08.264Z",
    "updatedAt": "2026-11-19T06:19:08.319Z",
    "hasReserve": false
  },
  "meta": {}
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


## Bidding

### Place a bid

`POST /api/v1/auctions/{id}/bids`  ·  **Auth:** User

Places a bid. **`Idempotency-Key` header is required** (8–128 chars, e.g. a UUID your app generates *once per user action*). If the request times out, retry with the **same key**: you get the original bid back (HTTP `200`, `meta.replayed: true`) instead of a duplicate. `amount` is a string with **exactly 2 decimals**.

**Headers**

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
Idempotency-Key: a1b2c3d4-0001-demo-key
```

**Body**

```json
{
  "amount": "38000.00"
}
```

**Response `201`** — success (first request)

```json
{
  "success": true,
  "message": "Bid placed successfully",
  "data": {
    "bid": {
      "id": "3a825108-4c46-477d-9c54-7363bf8b69bc",
      "auctionId": "2ca4c275-a43b-4021-8bf8-4ded560db4d9",
      "amount": "38000.00",
      "createdAt": "2026-11-19T06:19:17.235Z"
    },
    "auction": {
      "currentHighestBid": "38000.00",
      "minimumNextBid": "39000.00",
      "endsAt": "2026-11-20T02:19:06.176Z"
    }
  },
  "meta": {
    "replayed": false
  }
}
```

`minimumNextBid` in the response is the lowest amount the *next* bidder may bid.

**Headers for this case**

```http
Idempotency-Key: a1b2c3d4-0001-demo-key
```

**Body for this case**

```json
{
  "amount": "38000.00"
}
```

**Response `200`** — retry with the same key (replay)

```json
{
  "success": true,
  "message": "Bid already placed (replayed)",
  "data": {
    "bid": {
      "id": "3a825108-4c46-477d-9c54-7363bf8b69bc",
      "auctionId": "2ca4c275-a43b-4021-8bf8-4ded560db4d9",
      "amount": "38000.00",
      "createdAt": "2026-11-19T06:19:17.235Z"
    },
    "auction": {
      "currentHighestBid": "38000.00",
      "minimumNextBid": "39000.00",
      "endsAt": "2026-11-20T02:19:06.176Z"
    }
  },
  "meta": {
    "replayed": true
  }
}
```

**Headers for this case**

```http
Idempotency-Key: a1b2c3d4-0002-demo-key
```

**Body for this case**

```json
{
  "amount": "38500.00"
}
```

**Error response `422`** — bid too low

```json
{
  "success": false,
  "message": "Bid must be at least 39000.00",
  "errorCode": "BID_TOO_LOW",
  "details": {
    "minimumNextBid": "39000.00"
  }
}
```

**Headers for this case**

```http
Idempotency-Key: a1b2c3d4-0003-demo-key
```

**Body for this case**

```json
{
  "amount": "39000.00"
}
```

**Error response `409`** — you already hold the highest bid

```json
{
  "success": false,
  "message": "You already hold the highest bid",
  "errorCode": "ALREADY_HIGHEST_BIDDER",
  "details": {}
}
```

**Body for this case**

```json
{
  "amount": "39000.00"
}
```

**Error response `400`** — missing Idempotency-Key header

```json
{
  "success": false,
  "message": "Idempotency-Key header is required",
  "errorCode": "IDEMPOTENCY_KEY_REQUIRED",
  "details": {}
}
```

**Headers for this case**

```http
Idempotency-Key: a1b2c3d4-0004-demo-key
```

**Body for this case**

```json
{
  "amount": "39000"
}
```

**Error response `400`** — amount format (needs exactly 2 decimals)

```json
{
  "success": false,
  "message": "Invalid request",
  "errorCode": "VALIDATION_ERROR",
  "details": [
    {
      "path": "amount",
      "message": "Amount must be a decimal string with exactly 2 decimal places, e.g. \"12500.00\""
    }
  ]
}
```

**Headers for this case**

```http
Idempotency-Key: a1b2c3d4-0001-demo-key
```

**Body for this case**

```json
{
  "amount": "45000.00"
}
```

**Error response `409`** — same key reused for a different amount

```json
{
  "success": false,
  "message": "This Idempotency-Key was used for a different request",
  "errorCode": "IDEMPOTENCY_KEY_REUSED",
  "details": {}
}
```

**Body for this case**

```json
{
  "amount": "38000.00"
}
```

**Error response `401`** — not logged in

```json
{
  "success": false,
  "message": "Authentication required",
  "errorCode": "UNAUTHENTICATED",
  "details": {}
}
```

**Body for this case**

```json
{
  "amount": "38000.00"
}
```

**Error response `403`** — admins cannot bid

```json
{
  "success": false,
  "message": "Admin accounts cannot place bids",
  "errorCode": "ADMIN_CANNOT_BID",
  "details": {}
}
```

**Body for this case**

```json
{
  "amount": "38000.00"
}
```

**Error response `409`** — auction cancelled

```json
{
  "success": false,
  "message": "This auction was cancelled",
  "errorCode": "AUCTION_CANCELLED",
  "details": {}
}
```

**Body for this case**

```json
{
  "amount": "38000.00"
}
```

**Error response `409`** — auction already ended

```json
{
  "success": false,
  "message": "This auction has ended",
  "errorCode": "AUCTION_ENDED",
  "details": {}
}
```


## Admin — categories

### Create category

`POST /api/v1/admin/categories`  ·  **Auth:** Admin

A regular user token gets `403 FORBIDDEN` on every `/admin/*` endpoint.

**Headers**

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
```

**Body**

```json
{
  "name": "Books",
  "description": "Used and collectible books"
}
```

**Response `201`**

```json
{
  "success": true,
  "message": "Category created",
  "data": {
    "id": "4a353179-7909-4e7c-bcf4-1c4347996f13",
    "name": "Books",
    "slug": "books",
    "description": "Used and collectible books",
    "imageUrl": null,
    "isActive": true,
    "createdAt": "2026-11-19T06:19:17.818Z",
    "updatedAt": "2026-11-19T06:19:17.818Z"
  },
  "meta": {}
}
```


### List all categories

`GET /api/v1/admin/categories`  ·  **Auth:** Admin

Includes inactive ones and the number of products in each.

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "OK",
  "data": [
    {
      "id": "4a353179-7909-4e7c-bcf4-1c4347996f13",
      "name": "Books",
      "slug": "books",
      "description": "Used and collectible books",
      "imageUrl": null,
      "isActive": true,
      "createdAt": "2026-11-19T06:19:17.818Z",
      "updatedAt": "2026-11-19T06:19:17.818Z",
      "productCount": 0
    },
    {
      "id": "5d7d8921-74af-4171-a606-7441f7584bfc",
      "name": "Electronics",
      "slug": "electronics",
      "description": null,
      "imageUrl": null,
      "isActive": true,
      "createdAt": "2026-11-19T06:19:00.851Z",
      "updatedAt": "2026-11-19T06:19:00.851Z",
      "productCount": 3
    }
  ],
  "meta": {}
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### Update category

`PATCH /api/v1/admin/categories/{id}`  ·  **Auth:** Admin

Any of `name`, `description`, `imageUrl`. Renaming changes the slug.

**Headers**

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
```

**Body**

```json
{
  "description": "Used, rare and collectible books"
}
```

**Response `200`**

```json
{
  "success": true,
  "message": "Category updated",
  "data": {
    "id": "4a353179-7909-4e7c-bcf4-1c4347996f13",
    "name": "Books",
    "slug": "books",
    "description": "Used, rare and collectible books",
    "imageUrl": null,
    "isActive": true,
    "createdAt": "2026-11-19T06:19:17.818Z",
    "updatedAt": "2026-11-19T06:19:17.888Z"
  },
  "meta": {}
}
```


### Activate / deactivate category

`PATCH /api/v1/admin/categories/{id}/status`  ·  **Auth:** Admin

Inactive categories disappear from public lists and cannot receive new products. Categories are never deleted.

**Headers**

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
```

**Body**

```json
{
  "isActive": false
}
```

**Response `200`**

```json
{
  "success": true,
  "message": "Category status updated",
  "data": {
    "id": "4a353179-7909-4e7c-bcf4-1c4347996f13",
    "name": "Books",
    "slug": "books",
    "description": "Used, rare and collectible books",
    "imageUrl": null,
    "isActive": false,
    "createdAt": "2026-11-19T06:19:17.818Z",
    "updatedAt": "2026-11-19T06:19:17.918Z"
  },
  "meta": {}
}
```

**Error response `403`** — a normal user calling any admin endpoint (here GET /admin/categories)

```json
{
  "success": false,
  "message": "Insufficient permissions",
  "errorCode": "FORBIDDEN",
  "details": {}
}
```


## Admin — products

### Create product (draft)

`POST /api/v1/admin/products`  ·  **Auth:** Admin

Creates a **draft**. The auction terms (starting price, increment, optional reserve, currency) are set here and **frozen when published**.

**Headers**

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
```

**Body**

```json
{
  "name": "Google Pixel 7 Pro",
  "description": "128GB, obsidian. Excellent condition with box.",
  "categoryId": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
  "condition": "LIKE_NEW",
  "startingPrice": "30000.00",
  "minimumIncrement": "500.00",
  "reservePrice": "34000.00",
  "currency": "INR"
}
```

**Response `201`**

```json
{
  "success": true,
  "message": "Product draft created",
  "data": {
    "id": "0c59ab0f-b6aa-4cd6-8454-0dea917f2438",
    "name": "Google Pixel 7 Pro",
    "slug": "google-pixel-7-pro-880732",
    "description": "128GB, obsidian. Excellent condition with box.",
    "condition": "LIKE_NEW",
    "status": "DRAFT",
    "category": {
      "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
      "name": "Mobiles",
      "slug": "mobiles"
    },
    "images": [],
    "startingPrice": "30000.00",
    "minimumIncrement": "500.00",
    "reservePrice": "34000.00",
    "currency": "INR",
    "auction": null,
    "createdAt": "2026-11-19T06:19:17.981Z",
    "updatedAt": "2026-11-19T06:19:17.981Z"
  },
  "meta": {}
}
```

**Rules:** amounts are strings with ≤ 2 decimals and > 0; `reservePrice` ≥ `startingPrice`; only `INR` is accepted; `condition` is one of `NEW, LIKE_NEW, GOOD, FAIR, POOR`; category must exist and be active.

**Body for this case**

```json
{
  "name": "Google Pixel 7 Pro",
  "description": "128GB, obsidian. Excellent condition with box.",
  "categoryId": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
  "condition": "LIKE_NEW",
  "startingPrice": "30000.00",
  "minimumIncrement": "500.00",
  "reservePrice": "100.00",
  "currency": "INR"
}
```

**Error response `400`** — reserve below starting price

```json
{
  "success": false,
  "message": "Invalid request",
  "errorCode": "VALIDATION_ERROR",
  "details": [
    {
      "path": "reservePrice",
      "message": "Reserve price must be at least the starting price"
    }
  ]
}
```


### List products

`GET /api/v1/admin/products`  ·  **Auth:** Admin

All products in every status.

**Query parameters**

| Name | Type | Notes |
|---|---|---|
| `status` | `DRAFT` \| `PUBLISHED` \| `ARCHIVED` | |
| `categoryId` | uuid | |
| `search` | text | by name |
| `page` / `limit` | int | |

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "Products fetched successfully",
  "data": [
    {
      "id": "0c59ab0f-b6aa-4cd6-8454-0dea917f2438",
      "name": "Google Pixel 7 Pro",
      "slug": "google-pixel-7-pro-880732",
      "description": "128GB, obsidian. Excellent condition with box.",
      "condition": "LIKE_NEW",
      "status": "DRAFT",
      "category": {
        "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
        "name": "Mobiles",
        "slug": "mobiles"
      },
      "images": [],
      "startingPrice": "30000.00",
      "minimumIncrement": "500.00",
      "reservePrice": "34000.00",
      "currency": "INR",
      "auction": null,
      "createdAt": "2026-11-19T06:19:17.981Z",
      "updatedAt": "2026-11-19T06:19:17.981Z"
    },
    {
      "id": "ca44b175-df2b-47e8-a7a6-09635375db49",
      "name": "Standing Desk (Electric)",
      "slug": "sample-standing-desk-electric",
      "description": "Dual motor, 120x60cm bamboo top. Draft listing, photos still being added.",
      "condition": "NEW",
      "status": "DRAFT",
      "category": {
        "id": "0c48e499-9daf-4732-91a7-52494fbe0d94",
        "name": "Furniture",
        "slug": "furniture"
      },
      "images": [
        {
          "id": "b5245e09-bf80-449c-9843-4f31173f1724",
          "imageUrl": "https://picsum.photos/seed/standing-desk-electric-0/800/600",
          "sortOrder": 0
        },
        {
          "id": "83d4fab1-7d9b-4077-a9d5-f9b451c7638d",
          "imageUrl": "https://picsum.photos/seed/standing-desk-electric-1/800/600",
          "sortOrder": 1
        }
      ],
      "startingPrice": "15000.00",
      "minimumIncrement": "500.00",
      "reservePrice": null,
      "currency": "INR",
      "auction": null,
      "createdAt": "2026-11-19T06:19:09.557Z",
      "updatedAt": "2026-11-19T06:19:09.557Z"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 2,
    "totalPages": 1
  }
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### Get product

`GET /api/v1/admin/products/{id}`  ·  **Auth:** Admin

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "OK",
  "data": {
    "id": "0c59ab0f-b6aa-4cd6-8454-0dea917f2438",
    "name": "Google Pixel 7 Pro",
    "slug": "google-pixel-7-pro-880732",
    "description": "128GB, obsidian. Excellent condition with box.",
    "condition": "LIKE_NEW",
    "status": "DRAFT",
    "category": {
      "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
      "name": "Mobiles",
      "slug": "mobiles"
    },
    "images": [],
    "startingPrice": "30000.00",
    "minimumIncrement": "500.00",
    "reservePrice": "34000.00",
    "currency": "INR",
    "auction": null,
    "createdAt": "2026-11-19T06:19:17.981Z",
    "updatedAt": "2026-11-19T06:19:17.981Z"
  },
  "meta": {}
}
```


### Update product

`PATCH /api/v1/admin/products/{id}`  ·  **Auth:** Admin

Draft: any field from *Create product*. Published: **only `description`** can change (other fields return `PRODUCT_FIELD_LOCKED`). Archived: not editable.

**Headers**

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
```

**Body**

```json
{
  "description": "128GB, obsidian. Excellent condition, box and cable included."
}
```

**Response `200`**

```json
{
  "success": true,
  "message": "Product updated",
  "data": {
    "id": "0c59ab0f-b6aa-4cd6-8454-0dea917f2438",
    "name": "Google Pixel 7 Pro",
    "slug": "google-pixel-7-pro-880732",
    "description": "128GB, obsidian. Excellent condition, box and cable included.",
    "condition": "LIKE_NEW",
    "status": "DRAFT",
    "category": {
      "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
      "name": "Mobiles",
      "slug": "mobiles"
    },
    "images": [],
    "startingPrice": "30000.00",
    "minimumIncrement": "500.00",
    "reservePrice": "34000.00",
    "currency": "INR",
    "auction": null,
    "createdAt": "2026-11-19T06:19:17.981Z",
    "updatedAt": "2026-11-19T06:19:18.144Z"
  },
  "meta": {}
}
```


### Upload images

`POST /api/v1/admin/products/{id}/images`  ·  **Auth:** Admin

Upload one or more images in a single request. JPEG, PNG or WebP (checked by content, not file name), max **5 MB each**, max **8 per product**. Allowed on draft and published products.

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Body** (`multipart/form-data`)

| Field | Type | Notes |
|---|---|---|
| `images` | file (repeat the field for several files) | JPEG / PNG / WebP |

**Response `201`**

```json
{
  "success": true,
  "message": "Images uploaded",
  "data": {
    "id": "0c59ab0f-b6aa-4cd6-8454-0dea917f2438",
    "name": "Google Pixel 7 Pro",
    "slug": "google-pixel-7-pro-880732",
    "description": "128GB, obsidian. Excellent condition, box and cable included.",
    "condition": "LIKE_NEW",
    "status": "DRAFT",
    "category": {
      "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
      "name": "Mobiles",
      "slug": "mobiles"
    },
    "images": [
      {
        "id": "4cf5d048-acad-4708-9df6-8e7b8d68312b",
        "imageUrl": "http://localhost:3000/uploads/c3d056c9-cb58-4a30-b0fb-be95e0f3c288.png",
        "sortOrder": 0
      },
      {
        "id": "899ce305-e7b4-48e0-9aa7-e7752de180c3",
        "imageUrl": "http://localhost:3000/uploads/742eb06d-6c32-47ad-be2d-bcce65377005.png",
        "sortOrder": 1
      }
    ],
    "startingPrice": "30000.00",
    "minimumIncrement": "500.00",
    "reservePrice": "34000.00",
    "currency": "INR",
    "auction": null,
    "createdAt": "2026-11-19T06:19:17.981Z",
    "updatedAt": "2026-11-19T06:19:18.144Z"
  },
  "meta": {}
}
```

The `imageUrl` values are what you display. Order is given by `sortOrder`.


### Remove an image

`DELETE /api/v1/admin/products/{id}/images/{imageId}`  ·  **Auth:** Admin

A published product must always keep at least one image (`LAST_IMAGE`).

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "Image removed",
  "data": {
    "id": "0c59ab0f-b6aa-4cd6-8454-0dea917f2438",
    "name": "Google Pixel 7 Pro",
    "slug": "google-pixel-7-pro-880732",
    "description": "128GB, obsidian. Excellent condition, box and cable included.",
    "condition": "LIKE_NEW",
    "status": "DRAFT",
    "category": {
      "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
      "name": "Mobiles",
      "slug": "mobiles"
    },
    "images": [
      {
        "id": "4cf5d048-acad-4708-9df6-8e7b8d68312b",
        "imageUrl": "http://localhost:3000/uploads/c3d056c9-cb58-4a30-b0fb-be95e0f3c288.png",
        "sortOrder": 0
      }
    ],
    "startingPrice": "30000.00",
    "minimumIncrement": "500.00",
    "reservePrice": "34000.00",
    "currency": "INR",
    "auction": null,
    "createdAt": "2026-11-19T06:19:17.981Z",
    "updatedAt": "2026-11-19T06:19:18.144Z"
  },
  "meta": {}
}
```


### Publish product (creates the 24-hour auction)

`POST /api/v1/admin/products/{id}/publish`  ·  **Auth:** Admin

Creates the auction: `endsAt = startsAt + 24h`. Without `startsAt` the auction starts **immediately** (`ACTIVE`). With a future `startsAt` it is `SCHEDULED` and opens automatically at that time.

**Headers**

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
```

**Body**

```json
{
  "startsAt": "2026-11-19T08:19:18.745Z"
}
```

**Response `201`** — scheduled start

```json
{
  "success": true,
  "message": "Product published and auction created",
  "data": {
    "id": "857239e5-284f-46ef-8307-755f132562c9",
    "status": "SCHEDULED",
    "product": {
      "id": "0c59ab0f-b6aa-4cd6-8454-0dea917f2438",
      "name": "Google Pixel 7 Pro",
      "slug": "google-pixel-7-pro-880732",
      "description": "128GB, obsidian. Excellent condition, box and cable included.",
      "condition": "LIKE_NEW",
      "category": {
        "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
        "name": "Mobiles",
        "slug": "mobiles"
      },
      "images": [
        {
          "id": "4cf5d048-acad-4708-9df6-8e7b8d68312b",
          "imageUrl": "http://localhost:3000/uploads/c3d056c9-cb58-4a30-b0fb-be95e0f3c288.png",
          "sortOrder": 0
        }
      ]
    },
    "currency": "INR",
    "startingPrice": "30000.00",
    "currentHighestBid": null,
    "minimumIncrement": "500.00",
    "minimumNextBid": "30000.00",
    "bidCount": 0,
    "startsAt": "2026-11-19T08:19:18.745Z",
    "endsAt": "2026-11-20T08:19:18.745Z",
    "hasReserve": true,
    "reserveMet": false,
    "serverTime": "2026-11-19T06:19:18.840Z"
  },
  "meta": {}
}
```

Omit the body (send `{}`) to start now. `startsAt` must be now or later (UTC ISO-8601). A product can only be published once.

**Body for this case**

```json
{}
```

**Error response `400`** — at least one image is required

```json
{
  "success": false,
  "message": "At least one image is required to publish",
  "errorCode": "IMAGES_REQUIRED",
  "details": {}
}
```

**Body for this case**

```json
{}
```

**Response `201`** — start immediately

```json
{
  "success": true,
  "message": "Product published and auction created",
  "data": {
    "id": "08d611db-f76d-4a98-9e61-fe72c95ba9e3",
    "status": "ACTIVE",
    "product": {
      "id": "004aab06-3d8c-4158-a00e-f9ff05dcbcf2",
      "name": "Sony Xperia 1 V",
      "slug": "sony-xperia-1-v-db7592",
      "description": "128GB, obsidian. Excellent condition with box.",
      "condition": "LIKE_NEW",
      "category": {
        "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
        "name": "Mobiles",
        "slug": "mobiles"
      },
      "images": [
        {
          "id": "f13f3c95-71dc-4cf6-b8ff-53b6822f6598",
          "imageUrl": "http://localhost:3000/uploads/ed0f9fd3-e108-4db1-898e-d85d10586bab.png",
          "sortOrder": 0
        },
        {
          "id": "3cf6db35-1fca-4056-a8d5-a11a580f12a3",
          "imageUrl": "http://localhost:3000/uploads/5031d04a-9027-4b37-a8ca-50db7c0d170a.png",
          "sortOrder": 1
        }
      ]
    },
    "currency": "INR",
    "startingPrice": "30000.00",
    "currentHighestBid": null,
    "minimumIncrement": "500.00",
    "minimumNextBid": "30000.00",
    "bidCount": 0,
    "startsAt": "2026-11-19T06:19:19.015Z",
    "endsAt": "2026-11-20T06:19:19.015Z",
    "hasReserve": true,
    "reserveMet": false,
    "serverTime": "2026-11-19T06:19:19.040Z"
  },
  "meta": {}
}
```

**Body for this case**

```json
{}
```

**Error response `409`** — already published

```json
{
  "success": false,
  "message": "Only draft products can be published",
  "errorCode": "PRODUCT_NOT_DRAFT",
  "details": {}
}
```


### Archive product

`PATCH /api/v1/admin/products/{id}/archive`  ·  **Auth:** Admin

Hides a product from the public. **Rejected while its auction is `SCHEDULED` or `ACTIVE`** — cancel the auction first.

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Error response `409`** — auction still running

```json
{
  "success": false,
  "message": "Cancel the auction before archiving this product",
  "errorCode": "AUCTION_IN_PROGRESS",
  "details": {}
}
```


### Delete a draft product

`DELETE /api/v1/admin/products/{id}`  ·  **Auth:** Admin

Only drafts can be deleted (their uploaded images are removed too).

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "Product deleted",
  "data": null,
  "meta": {}
}
```


## Admin — auctions

### List all auctions

`GET /api/v1/admin/auctions`  ·  **Auth:** Admin

Like the public list but includes every status, the reserve price, and cancellation details.

**Query parameters**

| Name | Type | Notes |
|---|---|---|
| `status` | `SCHEDULED` \| `ACTIVE` \| `COMPLETED` \| `NO_BIDS` \| `RESERVE_NOT_MET` \| `CANCELLED` | |
| `search` | text | product name |
| `page` / `limit` | int | |

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "Auctions fetched successfully",
  "data": [
    {
      "id": "08d611db-f76d-4a98-9e61-fe72c95ba9e3",
      "status": "ACTIVE",
      "product": {
        "id": "004aab06-3d8c-4158-a00e-f9ff05dcbcf2",
        "name": "Sony Xperia 1 V",
        "slug": "sony-xperia-1-v-db7592",
        "description": "128GB, obsidian. Excellent condition with box.",
        "condition": "LIKE_NEW",
        "category": {
          "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
          "name": "Mobiles",
          "slug": "mobiles"
        },
        "images": [
          {
            "id": "f13f3c95-71dc-4cf6-b8ff-53b6822f6598",
            "imageUrl": "http://localhost:3000/uploads/ed0f9fd3-e108-4db1-898e-d85d10586bab.png",
            "sortOrder": 0
          },
          {
            "id": "3cf6db35-1fca-4056-a8d5-a11a580f12a3",
            "imageUrl": "http://localhost:3000/uploads/5031d04a-9027-4b37-a8ca-50db7c0d170a.png",
            "sortOrder": 1
          }
        ]
      },
      "currency": "INR",
      "startingPrice": "30000.00",
      "currentHighestBid": null,
      "minimumIncrement": "500.00",
      "minimumNextBid": "30000.00",
      "bidCount": 0,
      "startsAt": "2026-11-19T06:19:19.015Z",
      "endsAt": "2026-11-20T06:19:19.015Z",
      "hasReserve": true,
      "reserveMet": false,
      "serverTime": "2026-11-19T06:19:19.363Z",
      "reservePrice": "34000.00",
      "finalizedAt": null,
      "cancelReason": null,
      "cancelledAt": null,
      "cancelledBy": null
    },
    {
      "id": "329a8bf6-cc8d-4bad-aee0-47db6afa56ef",
      "status": "ACTIVE",
      "product": {
        "id": "0123a216-01fe-4260-80e0-c6a74d0cd213",
        "name": "LG 260L Double-Door Refrigerator",
        "slug": "sample-lg-260l-double-door-refrigerator",
        "description": "5 years old, cooling excellent, a few cosmetic scratches. Pickup only.",
        "condition": "FAIR",
        "category": {
          "id": "3508b00b-9a28-4bcd-9c4d-85395d65d353",
          "name": "Home Appliances",
          "slug": "home-appliances"
        },
        "images": [
          {
            "id": "023b7a78-1a14-491e-b9b3-310ba639683b",
            "imageUrl": "https://picsum.photos/seed/lg-260l-double-door-refrigerator-0/800/600",
            "sortOrder": 0
          },
          {
            "id": "a98160be-8434-4408-9e5a-a84ec0a287c3",
            "imageUrl": "https://picsum.photos/seed/lg-260l-double-door-refrigerator-1/800/600",
            "sortOrder": 1
          }
        ]
      },
      "currency": "INR",
      "startingPrice": "9000.00",
      "currentHighestBid": "9500.00",
      "minimumIncrement": "250.00",
      "minimumNextBid": "9750.00",
      "bidCount": 2,
      "startsAt": "2026-11-19T04:19:07.355Z",
      "endsAt": "2026-11-20T04:19:07.355Z",
      "hasReserve": false,
      "reserveMet": null,
      "serverTime": "2026-11-19T06:19:19.363Z",
      "reservePrice": null,
      "finalizedAt": null,
      "cancelReason": null,
      "cancelledAt": null,
      "cancelledBy": null
    }
  ],
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 9,
    "totalPages": 5
  }
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### Auction details

`GET /api/v1/admin/auctions/{id}`  ·  **Auth:** Admin

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "OK",
  "data": {
    "id": "07be1e23-7d25-4de3-8b28-54c4067cbaa1",
    "status": "ACTIVE",
    "product": {
      "id": "ed5e0956-06ed-427d-bc38-be926726729d",
      "name": "iPhone 13 128GB Midnight",
      "slug": "sample-iphone-13-128gb-midnight",
      "description": "Single owner, battery health 94%, original box and charger included. No scratches.",
      "condition": "LIKE_NEW",
      "category": {
        "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
        "name": "Mobiles",
        "slug": "mobiles"
      },
      "images": [
        {
          "id": "41302cb4-11eb-40b6-b25f-3e6454bcf5f8",
          "imageUrl": "https://picsum.photos/seed/iphone-13-128gb-midnight-0/800/600",
          "sortOrder": 0
        },
        {
          "id": "22e9c22c-3283-4062-9360-af51e7072bc9",
          "imageUrl": "https://picsum.photos/seed/iphone-13-128gb-midnight-1/800/600",
          "sortOrder": 1
        }
      ]
    },
    "currency": "INR",
    "startingPrice": "32000.00",
    "currentHighestBid": "38000.00",
    "minimumIncrement": "500.00",
    "minimumNextBid": "38500.00",
    "bidCount": 7,
    "startsAt": "2026-11-18T09:19:05.191Z",
    "endsAt": "2026-11-19T09:19:05.191Z",
    "hasReserve": true,
    "reserveMet": true,
    "serverTime": "2026-11-19T06:19:19.399Z",
    "reservePrice": "36000.00",
    "finalizedAt": null,
    "cancelReason": null,
    "cancelledAt": null,
    "cancelledBy": null
  },
  "meta": {}
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### All bids of an auction

`GET /api/v1/admin/auctions/{id}/bids`  ·  **Auth:** Admin

Highest first, **with real bidder identities** (name, email, phone).

**Query parameters**

| Name | Type | Default | Notes |
|---|---|---|---|
| `page` | int | 1 | |
| `limit` | int | 20 | max 100 |

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "Bids fetched successfully",
  "data": [
    {
      "id": "6c5333ab-8a91-4579-8582-bf3ae2ea649a",
      "amount": "38000.00",
      "createdAt": "2026-11-19T03:41:35.212Z",
      "user": {
        "id": "32d3a298-9ae1-4d55-a5e6-a69b86a8bcc7",
        "name": "Aarav S. Sharma",
        "email": "aarav@sample.dev",
        "phone": "+919800000101",
        "status": "ACTIVE"
      }
    },
    {
      "id": "a1e8b8e2-ef3c-45db-b50d-e82872417d61",
      "amount": "36500.00",
      "createdAt": "2026-11-19T01:04:05.209Z",
      "user": {
        "id": "8a5e4e1b-337d-4e8a-8210-ed89fa27114e",
        "name": "Sneha Reddy",
        "email": "sneha@sample.dev",
        "phone": "+919800000106",
        "status": "ACTIVE"
      }
    }
  ],
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 7,
    "totalPages": 4
  }
}
```


### Auction result

`GET /api/v1/admin/auctions/{id}/result`  ·  **Auth:** Admin

Winner or no-winner outcome. `skippedBids` lists bids ignored because the bidder was blocked at close.

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`** — completed auction with a winner

```json
{
  "success": true,
  "message": "OK",
  "data": {
    "auctionId": "70783b80-b8d6-4d82-9c8f-20978d2137c5",
    "status": "COMPLETED",
    "finalizedAt": "2026-11-19T06:19:08.010Z",
    "winner": {
      "user": {
        "id": "abccf189-8276-4dd5-be95-fe321d310de8",
        "name": "Ananya Iyer",
        "email": "ananya@sample.dev",
        "phone": "+919800000104"
      },
      "bidId": "b3d2bdc3-2584-47e0-8126-17ab91a46246",
      "amount": "29500.00"
    },
    "highestBid": "29500.00",
    "reservePrice": null,
    "skippedBids": [],
    "cancellation": null
  },
  "meta": {}
}
```

**Response `200`** — reserve not met (no winner)

```json
{
  "success": true,
  "message": "OK",
  "data": {
    "auctionId": "036fe18b-bfba-4143-a5dd-26ea1c659579",
    "status": "RESERVE_NOT_MET",
    "finalizedAt": "2026-11-19T06:19:09.258Z",
    "winner": null,
    "highestBid": "48000.00",
    "reservePrice": "65000.00",
    "skippedBids": [],
    "cancellation": null
  },
  "meta": {}
}
```


### Cancel an auction

`POST /api/v1/admin/auctions/{id}/cancel`  ·  **Auth:** Admin

Only `SCHEDULED` or `ACTIVE` auctions. **Final**: bids are kept, every bidder gets an `AUCTION_CANCELLED` notification, and the product is archived. `reason` is required (5–500 chars) and stored with the admin and time.

**Headers**

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
```

**Body**

```json
{
  "reason": "Item no longer available"
}
```

**Response `200`**

```json
{
  "success": true,
  "message": "Auction cancelled",
  "data": {
    "id": "08d611db-f76d-4a98-9e61-fe72c95ba9e3",
    "status": "CANCELLED",
    "product": {
      "id": "004aab06-3d8c-4158-a00e-f9ff05dcbcf2",
      "name": "Sony Xperia 1 V",
      "slug": "sony-xperia-1-v-db7592",
      "description": "128GB, obsidian. Excellent condition with box.",
      "condition": "LIKE_NEW",
      "category": {
        "id": "d894126b-dfd6-4fd8-a242-87205dbf0cee",
        "name": "Mobiles",
        "slug": "mobiles"
      },
      "images": [
        {
          "id": "f13f3c95-71dc-4cf6-b8ff-53b6822f6598",
          "imageUrl": "http://localhost:3000/uploads/ed0f9fd3-e108-4db1-898e-d85d10586bab.png",
          "sortOrder": 0
        },
        {
          "id": "3cf6db35-1fca-4056-a8d5-a11a580f12a3",
          "imageUrl": "http://localhost:3000/uploads/5031d04a-9027-4b37-a8ca-50db7c0d170a.png",
          "sortOrder": 1
        }
      ]
    },
    "currency": "INR",
    "startingPrice": "30000.00",
    "currentHighestBid": null,
    "minimumIncrement": "500.00",
    "minimumNextBid": null,
    "bidCount": 0,
    "startsAt": "2026-11-19T06:19:19.015Z",
    "endsAt": "2026-11-20T06:19:19.015Z",
    "hasReserve": true,
    "reserveMet": false,
    "serverTime": "2026-11-19T06:19:19.607Z",
    "reservePrice": "34000.00",
    "finalizedAt": null,
    "cancelReason": "Item no longer available",
    "cancelledAt": "2026-11-19T06:19:19.566Z",
    "cancelledBy": "7a0e79f6-024a-4427-bc54-f62cb7347d35"
  },
  "meta": {}
}
```

**Body for this case**

```json
{
  "reason": "Again please"
}
```

**Error response `409`** — already cancelled

```json
{
  "success": false,
  "message": "A CANCELLED auction cannot be cancelled",
  "errorCode": "AUCTION_NOT_CANCELLABLE",
  "details": {}
}
```


## Admin — dashboard

### Dashboard summary

`GET /api/v1/admin/dashboard/summary`  ·  **Auth:** Admin

Live counts plus the 10 most recent bids and winners.

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "OK",
  "data": {
    "totalProducts": 20,
    "totalCategories": 10,
    "activeAuctions": 8,
    "completedAuctions": 3,
    "auctionsWithNoBids": 1,
    "totalUsers": 8,
    "recentBids": [
      {
        "id": "3a825108-4c46-477d-9c54-7363bf8b69bc",
        "amount": "38000.00",
        "createdAt": "2026-11-19T06:19:17.235Z",
        "auctionId": "2ca4c275-a43b-4021-8bf8-4ded560db4d9",
        "user": {
          "id": "8a5e4e1b-337d-4e8a-8210-ed89fa27114e",
          "name": "Sneha Reddy"
        }
      },
      {
        "id": "3e938064-be36-40a3-a48e-2978ec9b54a2",
        "amount": "9500.00",
        "createdAt": "2026-11-19T05:39:07.363Z",
        "auctionId": "329a8bf6-cc8d-4bad-aee0-47db6afa56ef",
        "user": {
          "id": "d784f7f3-0b84-4e27-8066-50b5273cad93",
          "name": "Rohan Mehta"
        }
      }
    ],
    "recentWinners": [
      {
        "id": "07382c48-bde7-471b-b9db-0929f8d340fd",
        "auctionId": "e8ee112e-5013-4978-bae4-270e252e7a36",
        "winningAmount": "2800.00",
        "createdAt": "2026-11-19T06:19:08.848Z",
        "user": {
          "id": "d784f7f3-0b84-4e27-8066-50b5273cad93",
          "name": "Rohan Mehta"
        }
      },
      {
        "id": "172c89d9-d0dd-46f1-8bfb-5cbb972bc76d",
        "auctionId": "01f486e5-6c86-45b9-b9f8-2a9f54be7cdf",
        "winningAmount": "33000.00",
        "createdAt": "2026-11-19T06:19:08.586Z",
        "user": {
          "id": "d784f7f3-0b84-4e27-8066-50b5273cad93",
          "name": "Rohan Mehta"
        }
      }
    ]
  },
  "meta": {}
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


## Admin — users

### List users

`GET /api/v1/admin/users`  ·  **Auth:** Admin

**Query parameters**

| Name | Type | Notes |
|---|---|---|
| `search` | text | name or email |
| `status` | `ACTIVE` \| `BLOCKED` | |
| `page` / `limit` | int | |

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "Users fetched successfully",
  "data": [
    {
      "id": "ecab7de2-243b-4da3-b0a0-0af1fe53a603",
      "name": "Vikram Singh",
      "email": "vikram@sample.dev",
      "phone": "+919800000105",
      "status": "ACTIVE",
      "createdAt": "2026-11-19T06:19:04.610Z",
      "bidCount": 9,
      "winCount": 0
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```


### User and their activity

`GET /api/v1/admin/users/{id}`  ·  **Auth:** Admin

Profile, last 50 bids, and auctions won.

**Headers**

```http
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
  "success": true,
  "message": "OK",
  "data": {
    "user": {
      "id": "ecab7de2-243b-4da3-b0a0-0af1fe53a603",
      "name": "Vikram Singh",
      "email": "vikram@sample.dev",
      "phone": "+919800000105",
      "status": "ACTIVE",
      "createdAt": "2026-11-19T06:19:04.610Z"
    },
    "recentBids": [
      {
        "id": "300a8c43-621a-4205-8201-a5ae1b5d37fb",
        "auctionId": "e12416e5-581d-45d8-addf-0792b6f8cd6a",
        "amount": "115000.00",
        "createdAt": "2026-11-19T05:01:58.372Z"
      },
      {
        "id": "0805bfa3-dc7f-4f62-99d0-b8399c81e161",
        "auctionId": "dc04bece-d902-4ab5-90ba-fa614c90859f",
        "amount": "61000.00",
        "createdAt": "2026-11-19T04:31:06.023Z"
      }
    ],
    "wins": []
  },
  "meta": {}
}
```

_Lists are shortened to 2 items here; real responses contain up to `limit` items._


### Block / unblock a user

`PATCH /api/v1/admin/users/{id}/status`  ·  **Auth:** Admin

A blocked user cannot bid **immediately** (even with a valid token), cannot log in or refresh, and any bid they placed is skipped if they would otherwise win. Admins cannot be blocked.

**Headers**

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
```

**Body**

```json
{
  "status": "BLOCKED"
}
```

**Response `200`**

```json
{
  "success": true,
  "message": "User status updated",
  "data": {
    "id": "ecab7de2-243b-4da3-b0a0-0af1fe53a603",
    "name": "Vikram Singh",
    "email": "vikram@sample.dev",
    "status": "BLOCKED"
  },
  "meta": {}
}
```

---

## Errors & error codes

Every error uses the same envelope. HTTP status tells the category; `errorCode` tells exactly what happened.

| HTTP | errorCode | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Body/query/path failed validation. `details` lists `{ path, message }` per field |
| 400 | `IDEMPOTENCY_KEY_REQUIRED` | Bid sent without the `Idempotency-Key` header |
| 400 | `CATEGORY_INACTIVE` / `CATEGORY_NOT_FOUND` | Product uses an inactive / unknown category |
| 400 | `IMAGES_REQUIRED` / `TOO_MANY_IMAGES` / `NO_FILES` | Publish without images, > 8 images, or empty upload |
| 400 | `INVALID_START` / `INVALID_RESERVE` / `INVALID_CURRENCY` | Bad publish time, reserve below start price, currency other than INR |
| 401 | `UNAUTHENTICATED` / `INVALID_TOKEN` | Missing, expired or invalid access token → refresh or log in |
| 401 | `INVALID_CREDENTIALS` | Wrong email or password |
| 401 | `INVALID_REFRESH_TOKEN` / `REFRESH_TOKEN_REUSED` | Refresh token unknown/expired, or already used (session revoked) |
| 403 | `FORBIDDEN` | Logged in but not allowed (e.g. a user calling an `/admin` endpoint) |
| 403 | `USER_BLOCKED` | Account is blocked |
| 403 | `ADMIN_CANNOT_BID` | Admin accounts cannot bid |
| 403 | `CANNOT_BLOCK_ADMIN` | Admins cannot be blocked |
| 404 | `NOT_FOUND` | Resource (or route) does not exist |
| 409 | `EMAIL_TAKEN` / `PHONE_TAKEN` / `CATEGORY_EXISTS` | Duplicate |
| 409 | `ALREADY_HIGHEST_BIDDER` | You already hold the top bid; wait until someone outbids you |
| 409 | `AUCTION_ENDED` / `AUCTION_NOT_STARTED` / `AUCTION_CANCELLED` | Auction is not open for bidding |
| 409 | `IDEMPOTENCY_KEY_REUSED` | Same `Idempotency-Key` used for a different amount or auction |
| 409 | `PRODUCT_NOT_DRAFT` / `PRODUCT_ARCHIVED` / `PRODUCT_FIELD_LOCKED` / `LAST_IMAGE` | Product state does not allow this change |
| 409 | `AUCTION_IN_PROGRESS` / `AUCTION_NOT_CANCELLABLE` | Cannot archive a running auction / cancel a finished one |
| 413 / 415 | `UPLOAD_ERROR` / `UNSUPPORTED_IMAGE` | Image larger than 5 MB / not a real JPEG, PNG or WebP |
| 422 | `BID_TOO_LOW` | Below `minimumNextBid`. `details.minimumNextBid` tells you the minimum |
| 422 | `BID_TOO_HIGH` | Over 100× the current price (typo guard). `details.maximumBid` |
| 429 | `RATE_LIMITED` | Too many requests (login/register: 30 per 15 min per IP; bids: 10 per minute per user) |
| 500 | `INTERNAL_ERROR` | Unexpected server error |

### Typical bid flow for the mobile app
1. `GET /auctions/{id}` → show `currentHighestBid`, `minimumNextBid`, countdown from `endsAt` and `serverTime`.
2. Generate **one** UUID for this bid attempt. `POST /auctions/{id}/bids` with `{ "amount": minimumNextBid or higher }` and that UUID as `Idempotency-Key`.
3. Network error / timeout? **Retry with the same UUID** — never a new one. `200 replayed: true` means it had already gone through.
4. `422 BID_TOO_LOW` → refresh the auction and show the new `details.minimumNextBid`.
5. Poll `GET /auctions/{id}` (and `/users/me/notifications`) to see outbids and the final result.
