# Crimson Rhythm authentication and access

This branch adapts WhoAmI’s native-email and federated Cognito approach to Expo, one user type and Crimson’s own theme. No WhoAmI credentials or databases are shared. No address or phone field is collected.

## User flows

- Welcome leads to distinct Sign up and Sign in screens. Email signup sends Cognito’s confirmation code, then asks the user to sign in after verification. Resend, wrong/expired codes, password visibility, inline validation and password recovery are included. The password rule matches the pool: 8+ characters with uppercase, lowercase, number and symbol.
- Email/password operations call Cognito’s public client APIs directly over HTTPS. Passwords/codes are never written to the application database or persistent storage. The account API accepts only API Gateway-verified claims.
- Google and Apple are launched only after explicit selection using Cognito authorization-code/PKCE. Google requests select_account; Apple requests reauthentication. The iOS authentication session prefers ephemeral cookies. These are Cognito-federated system-browser flows, not separate native provider SDKs.
- A social signup for an already-provisioned identity explains that the account already exists and asks the user to choose Sign in. Matching emails are not automatically merged. Provider identity conflicts fail closed. This does not add a user-facing account-merging feature.
- Signout attempts backend token-family revocation, revokes Cognito refresh credentials, clears local state and ends the Cognito browser session. It does not log users out of unrelated Google/Apple services. Existing opaque billing IDs are preserved.
- New verified identities get the same server-owned 72-hour window for a normalized verified email. The minimal HMAC/deadline record survives account deletion. Native signup never admin-confirms users or bypasses email verification.

## Deploy the branch before testing real accounts

1. Deploy the changed cognito-base and cognito-finalize templates through the existing infrastructure workflow. The pool uses Essentials/managed-login v2 so prompt forwarding works, the public app client enables password/SRP/refresh auth, provider verified-email mapping and token revocation. Existing dev overrides already enable Google and localhost:8081 callbacks. Keep the callback, root logout and crimsonrhythm://welcome URLs allowlisted. Web logout returns to the configured local origin’s /welcome page.
2. Deploy the changed Lambda template and API artifact, and apply migration 011_authentication_and_free_access.sql with the existing migration job. The Lambda template creates a stable retained HMAC secret and grants the function read access. No new pipeline is introduced. Keep the HMAC key stable across deployments and backups.
3. Keep Crimson’s Google and Apple credentials in its existing per-environment Secrets Manager records. Apple uses its existing Services ID, Team ID, Key ID and private key; verify Cognito /oauth2/idpresponse is registered as the Apple/Google return URL. No dashboard changes were performed here.
4. Configure EXPO_PUBLIC_COGNITO_DOMAIN, EXPO_PUBLIC_COGNITO_CLIENT_ID and EXPO_PUBLIC_API_URL for the same environment. EXPO_PUBLIC_COGNITO_REGION defaults from the standard Cognito domain; set it explicitly for a custom domain. EXPO_PUBLIC_COGNITO_LOGOUT_URL is optional and must exactly match an allowlisted URL. Restart Metro after environment changes.
5. Cognito sends verification/reset emails. Existing UseSesEmail=false uses Cognito-managed delivery; if enabling SES delivery, verify the configured sender identity and delivery settings first. Register SES sender domains with Apple private relay when emailing relay addresses. No phone setup is needed.
6. Test signup → actual email delivery → confirm → email signin; resend/expired codes; reset → new password signin; Google chooser with multiple accounts; Apple relay; signout and choosing a different account. Rebuild installed clients if native configuration changes. Automated tests mock Cognito/provider requests; no live login, email send, store purchase or AWS deployment was performed.

## Data and access

Migration 011 adds verification/account status, stable opaque billing IDs, provider identities, retained email-hash deadlines and token-family revocations. Credentials remain in Cognito. Existing user UUIDs, cycle records and billing identities are preserved. RLS tests cover expiry, recreation, environment isolation, ownership and paid unlock. API tests cover choose-later denial after expiry, ignored client flags and replay after signout. API Gateway still authenticates all protected routes, including direct URL requests.

Development-only local browser access intentionally skips payment verification for UI testing even if the billing backend is unavailable. It does not grant production server permission. The production offline path requires renewed online verification; the 72-hour deadline cannot be extended by changing the device clock.

## Shared UI

Authentication uses a 440px maximum width and common fields, buttons, feedback and spacing. Settings panels use a 640px content limit; calendar width stays independent. Primary/secondary actions share hover, pressed, disabled and keyboard-focus states. The existing palette icon and speech-bubble theme selector remain on this branch. Palette colors and decoration choices are preserved.

## Deployment repair: missing account module

The previous workflow hard-coded the ZIP entry list and omitted accounts.mjs, so Lambda failed during module loading before migrations, preflight, or account synchronization could run. That affected both email and Google signin after Cognito authentication.

The existing workflow now installs locked runtime dependencies and runs scripts/package-api.sh. It packages every root runtime module, extracts the ZIP into an isolated temporary directory, imports the actual handler and checks unauthenticated OPTIONS (204) and protected requests (401) before uploading. Missing imports fail the build. Package/validator/workflow changes trigger a new artifact rather than reusing the broken ZIP. Tests also deliberately remove accounts.mjs to confirm the validator catches it.

After merging the repair, let the dev infrastructure workflow finish, including migration 011 and routing, then restart Metro. Signup/reset validation and the Cognito base template now use an 8-character minimum with uppercase/lowercase/number/symbol, matching WhoAmI. Existing longer passwords remain valid. The policy change takes effect in AWS when cognito-base deploys; no database password migration is needed. Provider icons are local PNG assets.

Actual Google login and verified-email signin still require a successful deployment; unit tests mock the provider interaction and exercise the shared account-initialization path. No account credentials are needed for the artifact check.
