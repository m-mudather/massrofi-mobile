# Google Play Console materials

These are draft declarations for the Play Console owner to review. Nothing has been uploaded.

## Listing assets

| Asset | File | Specification |
| --- | --- | --- |
| App icon | `icon-512.png` | 512 × 512 PNG, 32-bit |
| Feature graphic, English | `feature-graphic-en.png` | 1024 × 500 PNG |
| Feature graphic, Arabic | `feature-graphic-ar.png` | 1024 × 500 PNG |
| English phone screenshots | `screenshots/en/` | Five 1080 × 2160 PNG images |
| Arabic phone screenshots | `screenshots/ar/` | Five 1080 × 2160 PNG images |
| Listing text | `listing-en.md`, `listing-ar.md` | English and Arabic |

Screenshots were captured from the mobile app's browser preview using fictional local data. Replace them with screenshots from an Android device before uploading if the native appearance differs. Regenerate the icon and feature graphics with `node scripts/generate-store-assets.cjs` from `mobile/`.

## Store settings and support

- Package: `com.namilab.masareefi`
- Default language: Arabic; additional language: English
- Category: Finance
- App type: App
- Website: https://massrofi.nami-lab.com
- Privacy policy: https://massrofi.nami-lab.com/ar/privacy and https://massrofi.nami-lab.com/en/privacy
- Terms: https://massrofi.nami-lab.com/en/terms
- Refund policy: https://massrofi.nami-lab.com/en/refund
- In-app support: More → Feedback. Users can submit a problem or suggestion and read replies.
- Public support email: not defined in the repository. The Play Console owner must enter a monitored support email in Store settings.
- Developer: Nami Lab (`nami-lab`).

## Account deletion

- In Android: More → Profile → Delete account, then confirm with the password or the requested confirmation.
- On the web: sign in at https://massrofi.nami-lab.com/en/profile (Arabic: https://massrofi.nami-lab.com/ar/profile), open the danger zone, and choose Delete account.
- Public explanation without signing in: https://massrofi.nami-lab.com/en/privacy, under "Your rights". The updated mobile and deletion text must be deployed to the website before submission.
- Deletion removes the account and its financial records, and stops subscription renewals. Hashed identifiers are retained to prevent deleted purchases from being attached to another account.
- Users can delete individual financial records in the app and export their data before deleting the account.

## App access for review

The app requires an account. No production review account has been created.

1. Create a dedicated verified production account after deploying the backend. Do not enable two-factor authentication on it, or provide a reliable way for reviewers to complete it.
2. Add fictional wallets and transactions. Do not use real customer data.
3. Enter the credentials directly in Play Console → App content → App access. Do not commit them.
4. Add a Google Play license tester if reviewers need to test purchases.
5. Suggested reviewer instructions: sign in with the supplied email and password; use Home to add an expense; open More for budgets, sharing, assistant, subscriptions, and profile.

The local `store-en@example.com` and `store-ar@example.com` accounts exist only in the local test database.

## Data safety

| Question | Proposed answer |
| --- | --- |
| Does the app collect or share user data? | Yes, it collects user data. |
| Is all collected data encrypted in transit? | Yes for preview and production builds, which use HTTPS. |
| Can users request deletion? | Yes, in the app and on the web. |
| Is data sold or used for advertising by the Android app? | No. |

| Data type | Examples | Required or optional | Purpose and sharing |
| --- | --- | --- | --- |
| Personal info: name, email address, user IDs | Registration, profile, Google sign-in | Required for an account | Account management and app functionality |
| Personal info: other | Preferred language, profile image | Optional | App functionality |
| Financial info: other financial info | Wallets, transactions, balances, budgets, debts, savings goals | Collected when the user records finances | App functionality; visible to members of wallets the user chooses to share |
| Financial info: purchase history | Google Play purchase token, order ID, subscription status | Optional; only when subscribing | Verify and restore subscriptions. Google Play processes payment; Masareefi does not receive card details. |
| Photos | Receipts, profile picture, feedback images | Optional | App functionality |
| Files and docs | Imported CSV/XLSX transactions and restored backups | Optional | App functionality |
| Messages: other in-app messages | Assistant conversations | Optional | AI responses; relevant content is sent to the AI service provider |
| App activity: other user-generated content | Shopping lists, feedback, manually entered debt contacts | Optional | App functionality |
| App activity / device or other IDs | IP address and session information recorded by the server | Required for sessions | Security, fraud prevention, and account management |

AI features send relevant financial information, messages, or receipt images to the server and its AI provider when the user invokes them. Review whether the AI provider qualifies as a service provider under Google's definitions. Wallet sharing is an explicit user action.

The app does not read the device address book, SMS messages, or bank accounts. Biometric authentication is performed by Android; the app does not receive biometric templates. No advertising or crash-reporting SDK is included in the mobile dependencies.

## Permissions

| Permission | Use |
| --- | --- |
| Internet and network state | Synchronize data and detect reconnection |
| Camera | Capture receipts when the user chooses to |
| Notifications | Optional reminders |
| Biometric / fingerprint | Optional app lock |
| Google Play Billing | Purchase and restore subscriptions |

Android backup is disabled. Broad photo, video, and microphone permissions are blocked in the app configuration.

## Other declarations

- **Ads:** No ads in the Android app. The website may display ads to free users.
- **Financial features:** Select personal finance management / budgeting and expense tracking. The app does not provide loans, banking, payments between people, investments, or cryptocurrency services. Transfers only record movements between the user's tracked accounts.
- **Payments:** Android digital subscriptions use Google Play Billing. The Android app does not offer Paddle checkout.
- **Target audience:** Proposed 18 and over, because the app manages personal finances and paid subscriptions. Confirm in Play Console. Do not include the app in Designed for Families.
- **Content rating:** Complete the IARC questionnaire. The app contains no violence, sexual content, or gambling. Users can share wallets with invited people, send feedback, and interact with an AI assistant; disclose these interactions as requested.
- **Government, health, news:** Not applicable.
- **Closed testing:** If the developer account is a personal account subject to Google's closed-testing requirement, complete the required closed test before applying for production access. Check the current requirement in Play Console.
