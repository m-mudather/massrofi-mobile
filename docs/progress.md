# Masareefi mobile progress

## Phase 1 — Inventory and application foundation

Date: 2026-12-27. Status: complete.

### Delivered

- [Feature matrix](./feature-matrix.md): 94 features (F001–F094) covering the end-user pages and shared components, with mobile screens, API routes, permissions, offline behavior, and tests. Admin and marketing pages are listed separately as excluded. Every feature-level test remains planned / not yet run.
- Expo project in `mobile/`, using the same core versions as the read-only reference project. Dependencies are installed and recorded in `package-lock.json`.
- Independent identity: «مصاريفي – Masareefi», slug and scheme `masareefi`, Android package and iOS bundle `com.namilab.masareefi`, version `1.0.0`, Android version code `1`.
- Application, adaptive, monochrome, splash, notification, and favicon images generated from Masareefi's `ui/public` assets by `scripts/generate-assets.cjs`.
- SQLCipher enabled through the `expo-sqlite` config plugin. `expo-iap` 6.8.3 provides Google Play Billing and supports Expo 58 and React Native 0.88.1.
- Foundation: `App.tsx`, `index.ts`, light and dark themes based on `#0a7a5c`, reusable UI primitives, error boundary, and a welcome screen. Arabic RTL and English LTR switch immediately; language and theme preferences persist.
- Package scripts: `typecheck`, `test`, `check:api`, `check:play`, `build:android:preview`, and `build:android:production`. Tests use the Node test runner.

### Environments

| EAS profile | Environment | Android output | API | Web |
| --- | --- | --- | --- | --- |
| development | Staging | Development APK | https://staging-api.massrofi.nami-lab.com | https://staging.massrofi.nami-lab.com |
| preview | Staging | Internal APK | https://staging-api.massrofi.nami-lab.com | https://staging.massrofi.nami-lab.com |
| production | Production | AAB | https://api.massrofi.nami-lab.com | https://massrofi.nami-lab.com |

All profiles use remote EAS credentials. Signing credentials have not been generated or configured during this phase.

### EAS and Google Play

- No EAS project named `masareefi` existed before this phase. Created an independent project: [@nami-lab/masareefi](https://expo.dev/accounts/nami-lab/projects/masareefi).
- EAS project ID: `4830137a-4294-4ac6-9d30-9daea746e267`, recorded in `app.json`.
- The public Google Play listing for `com.namilab.masareefi` returned HTTP 404, so there is no public listing. This does not establish that the package ID is available. Availability and ownership can only be confirmed in Google Play Console.
- Nothing was registered on Google Play, built on EAS, submitted, or published.

### Installed dependencies

| Package | Version |
| --- | --- |
| expo | 58.1.0 |
| react / react-dom | 19.3.0 |
| react-native | 0.88.1 |
| react-native-web | 0.21.4 |
| react-native-paper | 5.15.5 |
| react-native-reanimated / react-native-worklets | 4.7.1 / 0.13.0 |
| typescript | 6.0.3 |
| expo-secure-store | 58.0.4 |
| expo-sqlite | 58.0.20 |
| expo-crypto | 58.0.9 |
| expo-auth-session | 58.0.21 |
| expo-web-browser | 58.1.0 |
| expo-document-picker | 58.0.5 |
| expo-sharing | 58.0.25 |
| expo-print | 58.0.9 |
| expo-image-manipulator | 58.0.16 |
| expo-background-task | 58.0.16 |
| expo-task-manager | 58.0.17 |
| expo-iap | 6.8.3 |

### Verification

- `npm run typecheck`: passed.
- `npm test`: 13 passed, including 5 foundation tests and 8 tests for concurrently developed synchronization and money utilities.
- `npm run check:api -- --offline`: passed; checked 157 local API routes.
- `npm run check:play`: passed local identity, asset, plugin, and build-profile checks.
- Expo configuration introspection confirmed SQLCipher, Android RTL support, and the Android package.
- Android and web JavaScript bundles exported successfully. Native device builds have not been run.
- Browser verification at 375 px: switched between English LTR and Arabic RTL, switched between light and dark themes, and reloaded with saved Arabic. There was no horizontal overflow.
- Fixed a startup bug found during browser verification: the language context omitted `isReady` from its memoized dependencies, leaving the app on the loading screen when the initial language was Arabic.

### Known issues and follow-up

- Core versions are pinned to match the reference project. `expo install --check` reports newer expected patches: Expo ~58.1.5, React Native 0.88.2, and react-native-worklets 0.13.3.
- npm reported 7 dependency vulnerabilities during installation (5 moderate, 2 high) and a deprecation warning for `react-native-vector-icons`.
- The initial Jest setup had a peer-dependency conflict, so tests use Node's built-in runner.
- The staging API was unreachable when checked. The production API `/health` endpoint returned OK.
- SQLCipher, biometrics, background tasks, and Google Play Billing require a native development build for device verification.
- Other work in `api`, `ui`, and `mobile` is proceeding concurrently. Recheck the feature matrix against those changes as later phases are implemented.

### Next phase

Integrate authentication, onboarding, and the authenticated application navigation, then continue through the remaining features in the mobile plan.

## Phase 2 — Authentication and initial offline synchronization

Status: implemented and verified locally.

- Added revocable mobile sessions in `api/src/routes/auth.routes.ts`, `api/src/middleware/auth.ts`, and `api/src/services/session.service.ts`, preserving web cookie authentication.
- Added `mobile/src/api/client.ts`, `mobile/src/auth/app-context.tsx`, and encrypted per-user storage in `mobile/src/sync/`.
- Verified an offline expense of 25.50 from 100: the balance remained 74.50 after restarting the browser preview and after synchronization.
- Blocker: no physical Android device or local Android SDK.

## Phase 3 — General synchronization

Status: implemented and verified locally.

- Added `api/prisma/migrations/20261227000000_mobile_sync/` and `api/src/services/sync-*.ts`.
- Tested the migration against legacy local data. Integration tests passed for transfers, conflicts, deletion, expired cursors, revoked sharing, and sessions.
- Fixed transfer synchronization so both bank accounts are read from the transaction legs.

## Phase 4 — User features

Status: implemented; individual test coverage is recorded in [feature-matrix.md](./feature-matrix.md).

- Added all user screens under `mobile/src/screens/` and connected them in `mobile/App.tsx`.
- Added the dashboard tour in `mobile/src/features/dashboard-tour.tsx` and verified it in the browser.
- Mobile and website type checks passed. Google sign-in still requires dedicated OAuth client IDs.

## Phase 5 — Android device features

Status: implemented; native verification pending.

- Added biometric locking, optional local reminders, and widgets in `mobile/src/features/device/` and `mobile/modules/masareefi-widgets/`.
- Widgets hide balances by default. Notification and widget links check the current account.
- Blocker: native behavior requires testing on an Android device.

## Phase 6 — Unified subscriptions

Status: implemented and tested with simulated providers.

- Added `api/prisma/migrations/20261227000100_google_play_billing/`, Google Play services, mobile billing, and website subscription management.
- API tests: 267 passed. Website browser checks covered pending checkouts, a simulated Google subscription, and the account-deletion warning.
- The website subscription page now refreshes whenever it opens, so changes made on another device appear immediately.
- Blocker: Google Play products and verification credentials.

## Phase 7 — Release preparation

Status: store materials, documentation, and signed Android builds prepared; device and external service verification pending.

- Created bilingual store materials in `mobile/store/`.
- Updated the website privacy policy for Android storage, Google Play, and account deletion.
- Wrote [release.md](./release.md) and [test-report.md](./test-report.md).
- Started replacement EAS builds to include the dashboard tour: preview `2a27472c-e4f6-48c9-8687-718082d0ca9f`, production `a2577e3f-8e22-43bd-90d9-ddc2d567d736`.
- Both replacement builds finished. Downloaded artifacts and verified signatures, package identity, and versions; see [release.md](./release.md).
- Next: deploy the backend to staging and run device and payment tests.
