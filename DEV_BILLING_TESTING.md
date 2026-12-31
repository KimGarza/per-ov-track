# Developer simulations and testing

- Every installed dev/stage release (Android internal/closed testing and Apple TestFlight) opens session-only simulated checkout immediately. Monthly and annual use the authenticated preview endpoint, never a platform purchase API or payment card. Sign-out, expiration, or ending the preview removes it. Production cannot use this endpoint.
- Direct native debug builds (`billing-test`, `billing-test-staging`) may still use RevenueCat Test Store with a public `test_` key; never upload a debug Test Store build to an app-store track.
- On a localhost dev browser, Ctrl+Shift+Space three times opens the original billing preview. Billing does not need a native triple-tap; other dev-only tools retain their existing gesture.
- Existing genuine subscriptions can be recognized in dev/stage; production accepts only verified genuine store transactions. The simulated session never replaces a real receipt.
- Configure `REVENUECAT_TEST_CUSTOMER_ID` for stage and prod with an existing test customer unique to each expected RevenueCat project. Keep a recognized test entitlement active on those fixtures. The deployment checks that the configured project returns the expected fixture and that stage accepts it while prod rejects it. Dev runs the check when a fixture is configured.


## Shared shortcut

On a localhost Expo dev browser, press **Ctrl+Shift+Space three times**, with no more than 1.5 seconds between presses. Keep the screen focused and move focus out of text fields. For other supported native dev tools, tap blank space three times; billing itself does not require this gesture. The listener is shared in `hooks/useDevShortcut.ts`. Environment checks live in `src/services/developmentAccess.ts`.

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
