# Developer simulations and testing

- Ordinary Android dev and stage store builds disable Google Play purchases. Debug builds can use RevenueCat Test Store. For actual Play checkout, build with `store-development-play-license-test` or `store-staging-play-license-test`. Distribute those builds only to Google Play license testers and verify the purchase sheet shows a test payment method before confirming.
- The localhost shortcut opens the preview controls. For simulated purchases, configure a matching private `DEV_PREVIEW_BRIDGE_SECRET` in the GitHub dev environment and the local Expo server environment. Use a randomly generated server-only value. Do not add an `EXPO_PUBLIC_` prefix. The local bridge signs a short-lived proof tied to the authenticated request.
- For mobile dev preview, assign the Cognito group `crimson-dev-billing-testers` in the dev user pool to the testers allowed to mutate previews. A fresh login is needed for a group change to reach the app. Stage and prod cannot use dev previews.
- Configure `REVENUECAT_TEST_CUSTOMER_ID` for stage and prod with an existing test customer unique to each expected RevenueCat project. Keep a recognized test entitlement active on those fixtures. The deployment checks that the configured project returns the expected fixture and that stage accepts it while prod rejects it. Dev runs the check when a fixture is configured.


## Shared shortcut

On a localhost Expo dev browser, press **Ctrl+Shift+Space three times**, with no more than 1.5 seconds between presses. Keep the screen focused and move focus out of text fields. On an installed native debug build configured for dev, **tap blank space three times** on the relevant screen. The listener is shared in `hooks/useDevShortcut.ts`. Environment checks live in `src/services/developmentAccess.ts`.

| Screen | Opens | How the simulation works |
| --- | --- | --- |
| Sign-in or sign-up | Dev account reset | No sign-in to open. Deletion requires the existing typed confirmation, a loopback Expo connection, and AWS permission. |
| Paywall | Simulated Monthly and Annual controls | Choose a plan to grant a preview for the signed-in dev session. The localhost bridge or dev tester group must authorize the action. |
| Billing / Subscription | Simulated subscription controls | Start, cancel, or end a preview for the same session. |
| Journal cover or open journal | Journal testing controls | Select an error such as a failed save or unavailable server. Use **Resume and reset** to clear the simulated fault. Normal journal access rules still apply. |

## Troubleshoot or add a simulation

- If the panel doesn't open, verify the dev environment, the localhost address on web, screen and input focus, and the timing. On native, tap blank space since the listener ignores controls and swipes.
- If the billing controls open but the plan fails to activate, verify the preview authorization above.
- When adding a simulation, reuse `useDevShortcut` on its screen. Enforce any backend permissions in the action itself. Add a row here with the screen, action, required access, and reset method. Cover any new trigger or permission rule in tests.
