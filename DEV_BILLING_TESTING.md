# Developer simulations and testing

- Ordinary Android dev store builds with the store sandbox flag allow Google Play checkout; ordinary Android stage store builds still disable it. RevenueCat Test Store requires a native debug build. Use the directly installed EAS profiles `billing-test` for dev or `billing-test-staging` for stage, with the corresponding development server. Do not submit these builds to Google Play or TestFlight. The SDK can use `EXPO_PUBLIC_REVENUECAT_TEST_KEY` from the matching Expo environment or the public `test_` SDK key in the corresponding AWS RevenueCat secret. If that secret already has a private `apiKey`, add the public value separately as `testStoreSdkKey`. For actual Play checkout, use `store-development` or `store-development-play-license-test` in dev, and `store-staging-play-license-test` in stage. Distribute those builds only to Google Play license testers and verify the purchase sheet shows a test payment method before confirming.
- On localhost, open the billing preview with the shared shortcut. The preview uses your signed-in dev session.
- Mobile dev preview uses a signed-in dev session. Stage and prod cannot use dev previews.
- Configure `REVENUECAT_TEST_CUSTOMER_ID` for stage and prod with an existing test customer unique to each expected RevenueCat project. Keep a recognized test entitlement active on those fixtures. The deployment checks that the configured project returns the expected fixture and that stage accepts it while prod rejects it. Dev runs the check when a fixture is configured.


## Shared shortcut

On a localhost Expo dev browser, press **Ctrl+Shift+Space three times**, with no more than 1.5 seconds between presses. Keep the screen focused and move focus out of text fields. On an installed native debug build configured for dev, **tap blank space three times** on the relevant screen. The listener is shared in `hooks/useDevShortcut.ts`. Environment checks live in `src/services/developmentAccess.ts`.

| Screen | Opens | How the simulation works |
| --- | --- | --- |
| Sign-in or sign-up | Dev account reset | No sign-in to open. Deletion requires the existing typed confirmation, a loopback Expo connection, and AWS permission. |
| Paywall | Simulated Monthly and Annual controls | Choose a plan to grant a preview for the signed-in dev session. |
| Billing / Subscription | Simulated subscription controls | Start, cancel, or end a preview for the same session. |
| Journal cover or open journal | Journal testing controls | Select an error such as a failed save or unavailable server. Use **Resume and reset** to clear the simulated fault. Normal journal access rules still apply. |

## Troubleshoot or add a simulation

- If the panel doesn't open, verify the dev environment, the localhost address on web, screen and input focus, and the timing. On native, tap blank space since the listener ignores controls and swipes.
- If the billing controls open but the plan fails to activate, check that you are signed in to dev and have accepted the current terms.
- When adding a simulation, reuse `useDevShortcut` on its screen. Enforce any backend permissions in the action itself. Add a row here with the screen, action, required access, and reset method. Cover any new trigger or permission rule in tests.
