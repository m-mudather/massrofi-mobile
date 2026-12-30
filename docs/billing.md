# Unified subscriptions

A Masareefi account has one subscription entitlement shared by Android and the web. Android purchases use Google Play Billing for `com.namilab.masareefi`. Web purchases use Paddle. The server verifies both providers and never grants access based on a tier or entitlement sent by a client.

## API contract

All paths are relative to the API root. Except for the two provider webhooks and the public catalog, endpoints require an authenticated session. Errors use `{ "error": "..." }`.

### GET /billing/subscription

Returns `{ "subscription": ... }`.

```json
{
  "subscription": {
    "isPro": true,
    "tier": "pro",
    "status": "active",
    "priceId": "masareefi_pro:monthly",
    "plan": "monthly",
    "currentPeriodEnd": "2027-01-27T00:00:00.000Z",
    "cancelAtPeriodEnd": false,
    "referralBonusEndsAt": null,
    "provider": "google",
    "verifiedAt": "2026-12-27T00:00:00.000Z",
    "entitlement": {
      "active": true,
      "tier": "pro",
      "expiresAt": "2027-01-27T00:00:00.000Z"
    },
    "canCheckout": false,
    "pendingCheckout": null,
    "managementUrl": "https://play.google.com/store/account/subscriptions?package=com.namilab.masareefi&sku=masareefi_pro"
  }
}
```

- `tier`: `free`, `starter`, or `pro`. `isPro` remains the legacy flag for any paid access.
- `provider`: `paddle`, `google`, or `null`. Admin grants and referral bonuses have no billing provider.
- `verifiedAt`: ISO timestamp of the last stored verification, or `null`.
- `status`: `active`, `trialing`, `grace_period`, `canceled`, `on_hold`, `paused`, `pending`, `past_due`, `expired`, `refunded`, `revoked`, `referral_bonus`, or `null`.
- `priceId`: Paddle price ID, or Google `productId:basePlanId`.
- `pendingCheckout`: `null` or `{ "provider": "paddle" | "google", "expiresAt": "..." }`.
- `managementUrl`: Google Play subscription management URL for Google subscriptions; otherwise `null`.
- Purchase tokens are never returned.

The endpoint refreshes stale data from providers when needed. If a provider is unavailable, it returns the last verified state. Google access ends at the verified expiry time. Paddle access scheduled for cancellation also ends at the end of that period.

### POST /billing/checkout-intent

Request:

```json
{ "provider": "google" }
```

Response:

```json
{
  "allowed": true,
  "obfuscatedAccountId": "<64-character identifier>",
  "products": [
    {
      "productId": "masareefi_starter",
      "basePlanId": "monthly",
      "tier": "starter",
      "interval": "monthly"
    }
  ],
  "expiresAt": "2026-12-27T00:15:00.000Z"
}
```

The server checks Paddle and Google Play before reserving a checkout for 15 minutes. It returns 409 if the account already has a subscription, including one that is pending, paused, or on hold, or if another checkout is pending. Provider outages fail the request rather than allowing a purchase.

Android must pass `obfuscatedAccountId` to Google Play Billing (`setObfuscatedAccountId`) and use the returned product and base plan IDs. Launch the purchase before `expiresAt`.

`provider: "paddle"` is also accepted, but the web normally uses the existing `POST /billing/checkout`.

### POST /billing/checkout

Existing web request `{ "tier": "starter" | "pro", "plan": "monthly" | "yearly" }` returns `{ "url": "..." }`. It uses the same cross-provider reservation. A subsequent web checkout replaces the user's previous unpaid Paddle checkout only after canceling the previous Paddle transaction.

### POST /billing/checkout/check

Added for the web overlay. Request `{ "transactionId": "txn_..." }`. Returns `{ "allowed": true }` if the authenticated user can open that Paddle checkout; otherwise returns 409.

### POST /billing/checkout-intent/cancel

Request: `{ "provider": "google" }` or `{ "provider": "paddle" }`.

Response: `{ "released": true }`. Releasing an absent reservation is idempotent. A reservation belonging to the other provider returns 409.

Android should call this when the user dismisses the purchase flow or it fails before a purchase is created. Do not cancel the reservation for a pending payment; send that purchase to verification instead. For Paddle, the server first cancels unpaid checkout transactions.

### POST /billing/google/verify

Request:

```json
{
  "purchaseToken": "<Google Play purchase token>",
  "productId": "masareefi_pro"
}
```

Response: `{ "subscription": <unified subscription> }`, matching `GET /billing/subscription`.

The server retrieves the purchase from Google Play Developer API `purchases.subscriptionsv2.get`, checks the product and account binding, stores the purchase, and acknowledges completed purchases. Failed acknowledgements are retried by reconciliation. A token belongs to only one Masareefi account.

### POST /billing/google/restore

Request:

```json
{
  "purchases": [
    {
      "purchaseToken": "<Google Play purchase token>",
      "productId": "masareefi_pro"
    }
  ]
}
```

Accepts up to 20 purchases. An empty array refreshes purchases already stored for the account. Response: `{ "subscription": <unified subscription> }`. Purchases belonging to another account return 409.

### POST /billing/google/rtdn

Google Cloud Pub/Sub push webhook. Requires `Authorization: Bearer <OIDC JWT>`. The server verifies the Google signature, configured audience, issuer, and verified service-account email. The decoded notification must have `packageName` equal to `com.namilab.masareefi`.

Response: `{ "received": true, "handled": true, "duplicate": false }`. Duplicate Pub/Sub message IDs are ignored. Every subscription notification causes the server to fetch the current state from Google, so delayed notifications do not restore outdated state.

### Other existing endpoints

- `POST /billing/sync` refreshes both providers and returns the unified subscription.
- `POST /billing/webhook` remains the signed Paddle webhook.
- `POST /billing/portal`, `/billing/change-plan`, `/billing/preview-change`, `/billing/cancel`, and `/billing/resume` manage Paddle subscriptions. They return 409 for a Google Play subscriber, who manages the subscription in Google Play.

## Product configuration

Create two auto-renewing subscription products in Google Play Console for `com.namilab.masareefi`, each with two base plans:

| Product ID | Base plan ID | Tier | Interval |
| --- | --- | --- | --- |
| `masareefi_starter` | `monthly` | Starter | Monthly |
| `masareefi_starter` | `yearly` | Starter | Yearly |
| `masareefi_pro` | `monthly` | Pro | Monthly |
| `masareefi_pro` | `yearly` | Pro | Yearly |

Paddle continues to use its four existing price variables.

## Lifecycle

| State | Access | New checkout |
| --- | --- | --- |
| Active or trial | Yes | Blocked |
| Canceled, before period end | Yes | Blocked |
| Google grace period | Yes, until Google's grace expiry | Blocked |
| Google account hold | No | Blocked |
| Paused | No | Blocked |
| Pending payment | No | Blocked |
| Paddle past due | No | Blocked |
| Expired, revoked, or fully refunded | No | Allowed after provider checks |

Partial refunds preserve access. A refund of an earlier billing period does not remove access for a later paid period. An approved full Paddle refund or chargeback cancels the Paddle subscription immediately.

If a completed purchase nevertheless conflicts with an existing subscription from the other provider, the server cancels or revokes the duplicate and requests a refund.

Offline clients should use the last verified entitlement only until its `expiresAt`, and retain the user's data after expiration.

## Reconciliation

The subscription reconciliation job runs hourly, both in-process and through `/internal/cron/subscription-reconcile`. It refreshes subscriptions, checks Google Voided Purchases, checks Paddle adjustments, retries acknowledgements, and closes expired Paddle checkouts. Checkout requests and stale subscription reads also refresh provider data.

## Account deletion

After re-authentication, `DELETE /auth/me` cancels Paddle subscriptions immediately, cancels unpaid Paddle checkouts, and stops Google Play renewals. If a provider cancellation fails, the account is retained and the user can retry. Deletion removes billing records and keeps only hashed identifiers needed to prevent deleted purchases from being attached to another account.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `GOOGLE_PLAY_PACKAGE_NAME` | Must be `com.namilab.masareefi`; this is also the default. |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | Service-account JSON, raw or base64-encoded. Use `application-default` to use Google Application Default Credentials. When unset, Google Play billing is disabled. |
| `GOOGLE_PLAY_PUBSUB_AUDIENCE` | Audience configured on the authenticated Pub/Sub push subscription. |
| `GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL` | Service account that signs Pub/Sub push requests. |
| `GOOGLE_PLAY_PRODUCTS` | Optional JSON array overriding the default products. Each entry has `productId`, optional `basePlanId`, `tier` (`starter` or `pro`), and `interval` (`monthly` or `yearly`). |
| `GOOGLE_PLAY_ALLOW_TEST_PURCHASES` | `true` by default, allowing Google Play license testers and review accounts. Set to `false` to reject test purchases. |

## Setup

1. Apply `api/prisma/migrations/20261227000100_google_play_billing/migration.sql` with the normal Prisma migration process.
2. Enable the Google Play Android Developer API and grant the backend service account access to view financial data and manage orders and subscriptions for Masareefi in Play Console.
3. Create and activate the subscription products and base plans.
4. Configure a Pub/Sub topic for Google Play real-time developer notifications, including subscriptions and voided purchases. Create an authenticated push subscription pointing to `/billing/google/rtdn`.
5. Configure Paddle webhook notifications for subscription events, transaction completion, and `adjustment.created` and `adjustment.updated`.
6. Test purchases, restoration, cancellation, and refunds with Google Play license testers and the Paddle sandbox.
