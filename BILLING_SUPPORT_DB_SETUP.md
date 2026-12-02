# Subscription setup — $1.99 monthly / $20 annually

## What is implemented

New database accounts automatically receive an inactive `subscription_access` record. Existing accounts are backfilled inactive and regain access only through verification; their data is not deleted. Signup/login goes to a simple two-plan screen. Choosing Monthly or Annual launches RevenueCat's `purchasePackage`, then the backend independently fetches the signed-in Cognito user's `premium` entitlement before unlocking the calendar, check-ins and journal. A client-supplied paid flag cannot unlock access.

The authenticated API verifies RevenueCat on every `/cycle/*` request. Missing/inactive entitlement returns 402; unavailable verification returns 503. Verified state is persisted in PostgreSQL. All tracking SQL uses the non-owner `crimson_paid_data` role and row-level security, checking account ownership, subscription expiry, a five-minute verification lease, and environment. This role cannot edit its subscription record or bypass RLS. Account management/deletion, billing/restore and support remain available without payment. The privileged migration/account-management role stays separate. The app checks access when opened/foregrounded and every minute; verification failure locks the paid UI without deleting cached records. An internet connection is required to verify access.

Allowed recurring products default to `crimson_monthly` and `crimson_annual`. The paywall accepts only matching Monthly/Annual packages, and USD prices must be 1.99 and 20 respectively. Other currencies show the actual store-localized price; checkout always confirms the final charge. Cancellation retains access until paid expiry; expired/refunded/revoked subscriptions are denied. Production rejects sandbox and Test Store transactions. No webhook dependency: authoritative status is fetched live on every tracking request.

## Dev: test purchases with NO real money

1. In **RevenueCat → Apps & providers**, create/select **Test Store**. Use the existing React Native SDK 11 integration; no payment card is collected by this flow.
2. In **Product catalog → Products**, create `crimson_monthly`, duration one month, USD **1.99**, and `crimson_annual`, duration one year, USD **20.00** for Test Store. Attach both to entitlement **`premium`**. Add them to the current/default offering's Monthly and Annual packages. If older Test Store products already use $3/$25, create replacement IDs (Test Store prices are immutable), use those IDs in the public app variables and backend environment variables below, and replace the offering packages.
3. In **Project settings → API keys**, copy the **Test Store public SDK key** (`test_...`). Set `EXPO_PUBLIC_REVENUECAT_TEST_KEY` in your local `.env.local` and EAS development environment. Set `EXPO_PUBLIC_APP_ENV=dev`; `.env.example` lists the public configuration. Keep `EXPO_PUBLIC_API_URL` pointed to the dev backend and use dev Cognito. Do not use real store SDK keys for dev testing.
4. Store a RevenueCat **secret API key supporting v1 subscriber reads** in AWS Secrets Manager as JSON `{"apiKey":"YOUR_SECRET_KEY"}`. Configure `RevenueCatSecretArn` under `Parameters` in `infra/overrides/dev/lambda.json`. Deploy the updated Lambda and run migration **009_subscription_access.sql** via the existing migration workflow. The deployment role must be able to create/grant the non-login role. The private Lambda needs outbound HTTPS to RevenueCat and access to Secrets Manager. No AWS deployment has been performed here.
5. Build a debug development client: `npx eas-cli@latest build --platform android --profile billing-test` (use `--platform ios` for iOS). Install it, then run `npx expo start --dev-client`. Both billing-test builds are explicitly Debug/debuggable, use the dev API configuration and do not submit to stores. Expo Go and web do not run this native checkout. Existing release/internal-store builds must not use a Test Store key; this app blocks that configuration before SDK initialization.
6. Create/sign into an account. Tracking stays locked. Tap either plan; RevenueCat's Test Store dialog lets you simulate success, failure or cancellation. Successful test purchase updates RevenueCat, then backend verification/database state unlocks the app. Failure/cancel must leave the account locked. Test Restore, logout/account switching, expiry and refunds from the RevenueCat dashboard. The paywall says **Development test · No real money**.

**Never submit a Test Store build to Apple/Google.** `billing-test` is for installed debug clients only. `store-development`/`store-staging` remain release/store profiles and intentionally disable checkout while configured for dev/stage. They cannot accidentally fall back to real purchases. Local browser development access is described below; it grants no production API or database permission.

## Production later — real charges only after configuration

Connect Google Play/App Store Connect to RevenueCat, create matching live subscriptions at **$1.99/month** and **$20/year**, attach them to the same premium entitlement/current offering, and supply platform-specific public keys (`EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`, `EXPO_PUBLIC_REVENUECAT_IOS_KEY`) to the production EAS environment. The production profile sets `EXPO_PUBLIC_APP_ENV=prod`; test keys are rejected. Deploy the production API/DB migration with its own RevenueCat secret and Cognito configuration. Only verified non-sandbox Apple/Google subscription records can grant production access. Store product/base-plan IDs must match RevenueCat.

For custom IDs, set `EXPO_PUBLIC_REVENUECAT_MONTHLY_PRODUCT_ID` / `EXPO_PUBLIC_REVENUECAT_ANNUAL_PRODUCT_ID` in the app and matching `REVENUECAT_MONTHLY_PRODUCT_ID` / `REVENUECAT_ANNUAL_PRODUCT_ID` Lambda variables (CloudFormation parameters `RevenueCatMonthlyProductId` and `RevenueCatAnnualProductId`). These IDs are public; secret API keys belong only in Secrets Manager. Rebuild after setting public build variables. No builds, submissions, live transactions, RevenueCat dashboard configuration or deployment were performed here.

Before release, test store sandbox purchases/restores/renewals/cancellation/refunds with the platform-specific SDK keys on isolated test infrastructure. Test Store is not a replacement for Apple/Google sandbox validation. Add your published Terms and Privacy Policy URLs before submission. Review subscription messaging and store configuration on device. Deleting an account/app does not cancel the store subscription.

Official instructions:
- https://www.revenuecat.com/docs/test-and-launch/sandbox/test-store
- https://www.revenuecat.com/docs/getting-started/installation/expo
- https://www.revenuecat.com/docs/api-v1/customers

## Menu behavior

Menu content uses a shared split layout. Themes is an exception: it opens a small dropdown over the unobscured calendar, stays open while selecting a theme, and previews changes immediately. Wide screens retain the full menu; phones retain a compact labeled rail beside the selected content. Selecting another item switches content immediately. Selecting the same root item again closes its content. Content X returns to the open menu. Back moves up through nested account pages, then closes content, then closes the menu. The menu X or outside backdrop closes everything. Android's hardware Back uses the same page history. Content scrolls independently, including while the keyboard is shown.

My Account contains separate Privacy & Data and Account options links. Account options contains Change password and Delete account. `/account` redirects into this same menu rather than opening a separate full-screen account experience. Help & Support uses one collapsed topic dropdown with Feedback, Technical issue, Account issue, Billing, and Other. The thank-you state appears after the backend accepts delivery.

## Clear cycle data deployment

Deploy migration `008_bounded_cycle_reset.sql` with the API changes. Current-cycle and selected-cycle ranges end on the device's today and preserve future entries; All cycle data clears every date and cycle setup. Range deletion includes check-ins, journal pages, and reflections as disclosed in the confirmation. The sync response now includes `resetTo` so updated clients preserve dates after the range. Older app builds do not understand this bound; rebuild/update clients before using bounded reset across multiple devices. No AWS deployment was performed as part of this change.

## Support delivery

The support form posts to Cognito-protected `POST /support/messages`. The backend saves the request in `support_messages` before calling SES. A success screen is shown only after SES accepts the email.

Before live testing, verify `crimsonrhythm.app` as an SES sending identity in the deployed region and ensure `support@crimsonrhythm.app` is a real receiving inbox/alias. SES sandbox accounts can send only to verified recipients. The private Lambda needs compatible outbound connectivity to SES. A failed send is stored as pending; automatic retry processing is not implemented.

## DBeaver tunnel

The optional CloudFormation template provisions a private EC2 host with no inbound SSH and a database-only security-group rule. It is not automatically deployed. Ensure the private subnet can reach SSM and SSMMessages endpoints (and EC2Messages where applicable), or has suitable outbound connectivity. Configure the Session Manager Plugin and AWS IAM access. After deployment:

```bash
aws ssm start-session --target INSTANCE_ID --document-name AWS-StartPortForwardingSessionToRemoteHost --parameters '{"host":["PRIVATE_RDS_HOST"],"portNumber":["5432"],"localPortNumber":["15432"]}'
```

DBeaver: host `127.0.0.1`, port `15432`, database `crimrhyth_dev`, credentials from AWS Secrets Manager. Configure TLS with the RDS CA and hostname verification appropriate for a tunnel. Terminate the temporary instance/stack when no longer needed.

## Cycle settings and calendar update

Migration `010_cycle_prediction_preferences.sql` stores an explicit ovulation cycle day, optional prediction baseline, custom estimate lengths and pause/resume preference. Refreshing anticipated dates changes calculation preferences only, not dated observations, check-ins or journal history. The calendar Update cycle data action opens Cycle Settings. Bottom tab navigation is removed; Insights, Faith and Journal remain available in the side menu. Future day check-ins are read-only; past dates use the same form with a muted sepia treatment and Edit/Cancel/Save. Themes expands within the persistent side menu. Clear choices start unselected, check real saved records, and offer calendar/month ranges before confirmation.

Browser preflight is handled by an unauthenticated `OPTIONS /{proxy+}` route in `infra/templates/routing.yml` and a 204 response before Lambda authentication. Actual API methods retain Cognito authorization. Deploy both the Lambda and routing stacks using the existing workflow, then confirm browser OPTIONS responses succeed for localhost:8081. The previous preflight 401 fix is implemented in source; no live AWS deployment is claimed.

## Development browser access

Local debug web builds on localhost, 127.0.0.1 or IPv6 loopback bypass the payment UI immediately after signin. `EXPO_PUBLIC_APP_ENV` may be absent or `dev`; explicit stage/prod and all release/native builds never use this UI bypass. No billing API response, RevenueCat key, or AWS approval is needed to open the local UI. This is development access, not a subscription, and does not implement the planned 72-hour free window.

Cloud operations still require authenticated server permission. The dev Lambda separately enables `DEV_BROWSER_BYPASS` through CloudFormation, validates the loopback origin and request hint, and issues short-lived sandbox database access. Staging/production hard-reject the bypass. The routing template allows common local origins/ports in dev (localhost:8081/8082, 127.0.0.1:8081/8082 and IPv6 loopback:8081). Deploy routing for new origins; an unavailable backend may prevent cloud sync but cannot lock the local payment UI.

The paywall omits the shared billing footer and account-navigation buttons, but keeps Sign out. Purchase/restore management remains in the account billing area. Signup/account-picker changes and the planned 72-hour free-access policy are separate pending work.
