# Masareefi mobile protocol

This document defines the initial contract between the Android app and the API. Implementation details may be refined here; keep both sides consistent.

## Authentication

- Requests with header `X-Masareefi-Client: mobile` to existing session-issuing auth endpoints return `{ user, tokens: { accessToken, refreshToken } }` in addition to existing behavior. Challenges (2FA, email verification) remain unchanged. Web requests without this header keep cookie-only behavior.
- Mobile sends `Authorization: Bearer <accessToken>`.
- `POST /auth/mobile/refresh` with `{ refreshToken }` returns `{ tokens: { accessToken, refreshToken } }`.
- `POST /auth/mobile/logout` with `{ refreshToken }` revokes the session and returns `{ ok: true }`.
- Sessions reuse the existing revocable `AuthSession` records and rotation/reuse detection.

## Entities

Entity names are Prisma model names:
`Account`, `BankAccount`, `Category`, `CategoryItem`, `Contact`, `Debt`, `Budget`, `SavingsGoal`, `RecurringRule`, `Transaction`, `ShoppingList`, `ListItem`, plus virtual `Transfer`.

`Transfer` fields: `fromBankAccountId`, `toBankAccountId`, `amount`, `date`, `note`. Its id is the `transferGroupId`. The two `Transaction` legs are also pulled as normal transactions. Editing or deleting a transfer must use `Transfer` so both legs change atomically.

## Push

`POST /api/sync/push`

```json
{
  "mutations": [
    {
      "mutationId": "uuid",
      "entity": "Transaction",
      "entityId": "client-generated-uuid",
      "type": "create",
      "baseVersion": 0,
      "changes": { "amount": 25.5 }
    }
  ]
}
```

`type`: `create` | `update` | `delete` | `action`.

Actions use `changes: { "action": "<name>", ... }`:
- `Debt`: `{ "action": "pay", "bankAccountId": "...", "amount": 10, "date": "...", "note": "..." }`
- `SavingsGoal`: `{ "action": "contribute", "amount": 10 }` (negative amounts withdraw)
- `ListItem`: `{ "action": "purchase", "bankAccountId": "...", "categoryId": "...", "date": "..." }`

Optional resolution on a new mutation:
`"resolution": { "choice": "local" | "server", "serverVersion": 3 }`.
The server rechecks `serverVersion`; if it changed again, it returns a new conflict.

Response:

```json
{
  "results": [
    {
      "mutationId": "uuid",
      "status": "applied",
      "version": 1,
      "record": {}
    }
  ]
}
```

`status`: `applied` | `conflict` | `rejected`.
- `record` is null after deletion.
- Conflict: `{ status: "conflict", base, local, server, serverVersion, fields: ["amount"], affectedAccounts: [...] }`. `base`, `local`, and `server` are records or null. `affectedAccounts` contains `{ id, name, currency, serverBalance, localBalance }` previews where applicable.
- Rejected: `{ status: "rejected", code: "FORBIDDEN" | ..., error: "..." }`.

Mutations are idempotent by user and mutation id. Reusing a mutation id with a different payload is rejected. The user identity comes only from the session.

## Pull

`GET /api/sync/pull?cursor=<opaque>&limit=200`

Without a cursor, start a full snapshot.

```json
{
  "changes": [
    {
      "entity": "Transaction",
      "entityId": "id",
      "version": 1,
      "deleted": false,
      "data": {}
    }
  ],
  "cursor": "opaque",
  "hasMore": false,
  "reset": false,
  "resetDone": false
}
```

- `reset: true` on the first page of a full snapshot. The client stages snapshot pages and replaces its server state only when `resetDone: true`, preserving pending local mutations.
- Subsequent snapshot pages have `reset: false`; the client knows it is in a snapshot until `resetDone`.
- Expired cursor: HTTP 410 with `{ "error": "...", "code": "CURSOR_EXPIRED" }`; restart without a cursor.
- Revoked sharing access removes previously visible records from the client, either through deleted changes or a reset.
- Account records include `accessRole` and `allowedBankAccountIds` for the requesting user.
- Transaction receipts may be omitted from bulk pulls; include `hasReceipt` and fetch receipts through `GET /api/transactions/:id`. Pending local receipts remain available offline.
