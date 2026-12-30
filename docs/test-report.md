# Masareefi test report

Tests ran on macOS against a separate local PostgreSQL database. Browser tests used the Expo web preview of the mobile app and the Next.js website. The browser preview stores data in IndexedDB; it does not verify Android SQLCipher or other native features.

## Automated checks

| Check | Environment | Result |
| --- | --- | --- |
| `mobile`: `npm run typecheck` | Node.js | Passed |
| `mobile`: `npm test` | Node.js and SQLite | 13 passed, 0 failed |
| `mobile`: `npm run test:integration` | Mobile sync store and local API | 7 passed, 0 failed |
| `mobile`: `npm run check:api -- --offline` | Local source | Passed; 157 API routes checked |
| `mobile`: `npm run check:play` | Local configuration | Passed |
| Android JavaScript export | Expo | Passed |
| `api`: `npm test` | Local PostgreSQL | 267 passed, 0 failed |
| `api`: `npm run build` | Node.js | Passed |
| `ui`: `npm run typecheck` | Node.js | Passed |
| `ui`: `npm run lint` | ESLint | 0 errors; 1 warning in `wallet-sharing-panel.tsx` |
| `ui`: `npm test` | Vitest | 81 passed |
| `ui`: `npm run build` | Next.js | Passed |

## Database migration

The previous migrations were applied to a local test database, and legacy records including a transfer were inserted. Both new migrations then applied successfully. The backfilled synchronization records matched the existing financial data. A schema comparison showed only a difference in the name of a `ReferralReward` index, which is unrelated to these migrations.

## Synchronization and authentication

The integration tests in `mobile/tests/integration/api-sync.ts` passed:

1. An offline expense persisted after reopening the database and reached the web API once.
2. Independent edits merged. Conflicting edits to the same field remained unresolved after restart and could then be resolved.
3. Retrying a transfer after losing the server response created only one transfer, and both balances matched.
4. Editing a transaction that another client deleted created a conflict.
5. The remaining financial entities synchronized.
6. An expired cursor triggered a reload, and revoked sharing rejected offline writes.
7. Mobile sessions rotated and could be revoked without changing web cookie authentication.

Unit tests in `mobile/tests/sync-store.test.ts` also cover rejected changes, preservation of pending changes during a reset, local database upgrades, and currency precision.

## Billing

`api/src/test/unified-billing.integration.test.ts` passed as part of the API suite. It uses simulated provider responses and covers both providers, concurrent checkout, account binding, restoration, duplicate notifications, renewal, cancellation, grace periods, refunds, expiration, and account deletion.

## Browser verification

- Registered a user in the mobile preview and completed onboarding.
- Added an offline expense of 25.50 to a balance of 100. After reloading with the API blocked, the balance was 74.50. Reconnecting synchronized the expense automatically.
- Created a conflict between local and server edits. It persisted after reloading and was resolved.
- Deleted a transaction and undid the deletion; created a recurring transaction; used save and add another.
- Opened the main application screens. Arabic rendered right to left at 390 px without horizontal overflow.
- Signed out, which removed local browser databases. A second account did not show the first account's data.
- The website displayed the same balance and transactions as the mobile preview.
- The dashboard tour appeared after signing in, opened the transaction form from its second step, completed in Arabic, and did not reappear after reloading.
- Captured dashboard, transactions, wallets, reports, and budgets in English and Arabic at 432 × 864 using fictional data. No horizontal overflow occurred.
- On the website, a pending Google Play checkout disabled web subscriptions. An unfinished web checkout could be canceled.
- A simulated Google Play subscription enabled Pro on the website in English and Arabic, hid web purchase options, and linked to Google Play management.
- The website account-deletion confirmation displayed the subscription warning. The deletion was canceled.

## Android build artifacts

The final preview APK and production AAB were built successfully. Their signatures, package identifiers, versions, and checksums were checked as described in [release.md](./release.md).

## Not yet verified

- Installation and operation on physical Android devices, including SQLCipher, biometrics, notifications, widgets, background synchronization, large fonts, and TalkBack.
- Installation of an APK generated from the production AAB.
- Real Google Play license-tester purchases and Paddle sandbox purchases across platforms.
- Google sign-in, because Masareefi OAuth client IDs are not configured.
- Mobile synchronization against staging or production. The backend changes have not been deployed.
- Exhaustive interaction testing of every feature in the [feature matrix](./feature-matrix.md).
