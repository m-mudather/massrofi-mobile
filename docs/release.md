# Masareefi release instructions

**Release status: not yet ready for Google Play upload.** See the outstanding items below. No application has been submitted or published, and production has not been changed.

## Application identity

| Setting | Value |
| --- | --- |
| Name | مصاريفي – Masareefi |
| Android package | `com.namilab.masareefi` |
| Version | `1.0.0` |
| Android version code | `1` |
| EAS project | `@nami-lab/masareefi` (`4830137a-4294-4ac6-9d30-9daea746e267`) |
| Signing | Dedicated Masareefi upload keystore managed by EAS |

## Build artifacts

Both final builds completed successfully on EAS and include the dashboard tour. The files are stored locally and excluded from Git.

| Artifact | EAS build | Configured API | SHA-256 |
| --- | --- | --- | --- |
| `mobile/artifacts/masareefi-1.0.0-preview.apk` | [2a27472c](https://expo.dev/accounts/nami-lab/projects/masareefi/builds/2a27472c-e4f6-48c9-8687-718082d0ca9f) | `https://staging-api.massrofi.nami-lab.com` | `81a79c311ffad45e689dacf895e49708c85d7e8a3145aae2902bc24745154994` |
| `mobile/artifacts/masareefi-1.0.0-production.aab` | [a2577e3f](https://expo.dev/accounts/nami-lab/projects/masareefi/builds/a2577e3f-8e22-43bd-90d9-ddc2d567d736) | `https://api.massrofi.nami-lab.com` | `f677c63335a68b5caef57f8d6c2c41e359c1e933afaa859ab0f0c336202e5a90` |

Verification results:

- Both manifests contain package `com.namilab.masareefi`, version `1.0.0`, version code `1`, minimum SDK 24, and target SDK 36. Android backup is disabled.
- The AAB passed `jarsigner -verify`. Warnings were the expected self-signed certificate warning and additional Java archive warnings. The APK's v2 signature and content digest were verified separately.
- Both artifacts use the same upload certificate:
  - SHA-1: `04:6A:13:52:2C:AE:D7:FB:12:0E:B8:A3:58:70:15:32:D4:F0:C2:03`
  - SHA-256: `BD:4D:A1:F3:39:ED:2A:B3:BD:67:4D:B2:3C:A6:1C:F8:7E:E5:7E:57:FD:CD:86:5D:BB:22:8D:2B:A8:DB:10:66`
- The AAB contains both home-screen widgets and SQLCipher. All 64-bit native libraries in the AAB have ELF load segments aligned to at least 16 KB.
- The server environment of each artifact comes from its EAS build profile in `eas.json`. Both bundles include the list of known environment URLs defined in `src/lib/env.ts`; neither contains the local development API URL.
- Neither artifact has been installed on an Android device.

## Links and store materials

- [Privacy policy in Arabic](https://massrofi.nami-lab.com/ar/privacy)
- [Privacy policy in English](https://massrofi.nami-lab.com/en/privacy)
- [Delete account on the web](https://massrofi.nami-lab.com/en/profile), after signing in. The public privacy policy also explains deletion.
- In the Android app: More → Profile → Delete account.
- [Store listing, graphics, screenshots, and Play Console declarations](../store/play-console.md)
- [Test report](./test-report.md)
- [Feature matrix](./feature-matrix.md)

## Install and test

Keep `api`, `ui`, and `mobile` as sibling directories. From the project root:

```sh
(cd api && npm ci)
(cd ui && npm ci)
(cd mobile && npm ci)
```

Use a separate local PostgreSQL database for tests. The integration harness creates and drops isolated schemas.

```sh
export TEST_DATABASE_URL='postgresql://masareefi:devpassword@localhost:5433/masareefi'
export DATABASE_URL="$TEST_DATABASE_URL"
(cd api && npm test && npm run build)
(cd ui && npm run typecheck && npm run lint && npm test && npm run build)
(cd mobile && npm run typecheck && npm test && npm run test:integration && npm run check:api -- --offline && npm run check:play)
```

For local mobile development, create `mobile/.env.local` with `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_WEB_URL`, then run `npx expo start` in `mobile`. The web target is only a development preview; Android uses encrypted SQLCipher storage.

## Deploy the server

1. Apply the changes to staging first. Record the currently deployed API and website versions.
2. Take a PostgreSQL backup and confirm that it can be restored.
3. Configure the Google Play variables described in [billing.md](./billing.md) in the server's secret settings. Optionally configure `GOOGLE_MOBILE_CLIENT_IDS` for Google sign-in.
4. In `api`, with `DATABASE_URL` pointing to the intended environment, run:

```sh
npx prisma migrate status
npx prisma migrate deploy
npm run build
```

The new migrations are:

- `api/prisma/migrations/20261227000000_mobile_sync/migration.sql`: adds synchronization tables, triggers, and backfilled records.
- `api/prisma/migrations/20261227000100_google_play_billing/migration.sql`: adds Google Play subscription and checkout tables.

The synchronization migration locks the financial tables while installing triggers and backfilling data. Schedule it during a low-traffic period and measure its duration on a copy of the production database. Do not use `prisma db push` for deployment, because the synchronization triggers are installed by the SQL migration.

5. Deploy the API, then the website. The Vercel build command in `api/vercel.json` also runs `prisma migrate deploy`. Confirm that the hourly `/internal/cron/subscription-reconcile` job is active.
6. Check `/health`, web sign-in, mobile sign-in, and an authenticated `GET /api/sync/pull`. Verify existing wallet balances and create a test transaction on each platform.
7. Repeat on production only after staging passes, then distribute the Android build.

## Build Android packages

Sign in with `npx eas-cli login` using an account with access to `nami-lab`. From `mobile`:

```sh
npm run build:android:preview
npm run build:android:production
```

The preview profile builds an APK for `https://staging-api.massrofi.nami-lab.com`. The production profile builds an AAB for `https://api.massrofi.nami-lab.com`. Both use the same Masareefi upload key. For subsequent releases, increase `expo.android.versionCode` in `app.json` and update `expo.version` and `package.json` together.

Android sign-in uses the native Google SDK. Set the API's GOOGLE_CLIENT_ID to the Masareefi **Web** OAuth client ID. Deploy GET /auth/google/config or set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID to the same public ID at build time. Never include a client secret. In the same Google project register Android OAuth credentials for com.namilab.masareefi with the SHA-1 of each installed build (debug, signed preview and Play App Signing as applicable). The Android client ID is not the token audience.

Rebuild the native app after installing the dependency. Expo Go and an OTA update to a build missing the module cannot test this flow. Test account selection, cancellation, new and returning users, 2FA, logout and switching accounts on an Android device with Play services. Confirm a subsequent authenticated sync succeeds. Test the Play-signed build separately.

Reminders are scheduled locally on the device. Remote push notifications are not implemented; `npm run check:play -- --release` reports the absence of `google-services.json`.

### Verify downloaded artifacts

```sh
shasum -a 256 mobile/artifacts/*
jarsigner -verify -verbose -certs mobile/artifacts/masareefi-1.0.0-production.aab
keytool -printcert -jarfile mobile/artifacts/masareefi-1.0.0-production.aab
apksigner verify --verbose --print-certs mobile/artifacts/masareefi-1.0.0-preview.apk
aapt dump badging mobile/artifacts/masareefi-1.0.0-preview.apk
```

`apksigner` and `aapt` are part of the Android SDK. Generate a universal APK from the AAB with bundletool:

```sh
java -jar bundletool.jar build-apks --bundle=mobile/artifacts/masareefi-1.0.0-production.aab --output=/tmp/masareefi.apks --mode=universal
```

Without signing options, bundletool signs the generated APK with a debug key. For distribution testing through Google Play, use an internal testing track so the installed app uses Play App Signing.

Before uploading, recheck the [Google Play target API requirement](https://support.google.com/googleplay/android-developer/answer/16561298) and [16 KB page-size requirement](https://developer.android.com/guide/practices/page-sizes).

## Rollback

1. If an Android release causes problems, halt its rollout in Google Play Console. Publish a corrected build with a higher `versionCode`, signed with the same upload key. Android does not normally install an older version over a newer one. Tell users not to uninstall or clear app data before synchronizing, because that deletes pending local changes.
2. If the website causes problems, redeploy the previous website version.
3. If the API causes problems, prefer a forward fix. The previous API can use the original financial tables, and the database triggers continue recording its writes. However, the previous API does not provide mobile synchronization or recognize Google Play subscriptions. Rolling back the API can therefore grant incorrect billing behavior if Google Play subscribers exist. Stop new checkouts and reconcile subscriptions before restoring an older API.
4. Leave the additive database tables and triggers in place during an application rollback. Do not drop `SyncMutation`, because it prevents retried mobile requests from being applied twice.
5. Restore the pre-migration database backup only as a last resort, after stopping writes and saving any newer data. Restoring a backup loses later transactions unless they are recovered separately. Mobile devices would need a full resynchronization while preserving their pending changes.
6. If a Prisma migration fails partway, inspect `npx prisma migrate status`, fix the cause, and use `npx prisma migrate resolve` only after confirming the actual database state.

## Outstanding requirements

- Deploy the backend and website changes to staging and production. Production `/health` responded, but the new backend has not been deployed. Staging was unreachable.
- Confirm ownership and availability of `com.namilab.masareefi` in Google Play Console and enable Play App Signing.
- Create and activate the Google Play subscription products, configure the backend service account and Pub/Sub notifications, and test purchases with license testers and Paddle sandbox.
- Configure Google OAuth clients if Google sign-in is required. Email and password sign-in do not require them.
- Provide a public support email and create a production review account directly in Play Console.
- Test the preview APK and an APK generated from the AAB on physical Android devices.
