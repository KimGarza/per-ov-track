> Historical checklist from PR #77. The current interface and synchronization repair is documented in [CALENDAR_SYNC_REPAIR.md](CALENDAR_SYNC_REPAIR.md); it removes the questionnaire and manual conflict workflow.

# Cycle onboarding, calendar and reliability changes

This branch implements the combined December 3 implementation list. It is intended for manual merge into dev. No deployment, mobile build, store submission or merge is performed by this branch's preparation.

## Account and optional questionnaire

- [x] Terms acceptance is the only required account setup. No name question is added. All sign-in methods converge on the same server-enforced consent gate. Incomplete accounts can be provisioned but cannot access protected tracking APIs until consent is recorded.
- [x] Unknown account verification has its own retry state; network failure is not missing consent. A valid native signed grant can establish previously accepted terms while offline. Older grants without consent require an online check once.
- [x] Immediately after required terms and before plan choice, four optional questionnaire steps cover goals, cycle predictability, typical lengths/flow, contraception/method, pregnancy, postpartum, breastfeeding and an exact/approximate known period start.
- [x] Skip, continue, finish and dismissible notice states are account-scoped and synchronized. Partial answers/drafts survive navigation. Skipping during an unavailable initial download records a local choice that is promoted to account settings after hydration, without overwriting unknown cloud answers. The profile remains editable in Cycle Settings. Android Back dismisses/skips; it never submits default answers as completed.

## Cycle model and calendar

- [x] Remove learning from uninterrupted runs of daily logs. Only explicit period starts establish reported anchors. Legacy records are preserved without inventing missing starts or ends. The old synthetic predictionStart does not become an observation.
- [x] Bleeding category, flow, position and unexpected-pattern flag are separate. Period/spotting/other/unsure, start/ongoing/last bleeding day/unknown, and optional period association round-trip through local and cloud storage.
- [x] A correction can explicitly replace an earlier reported start, preserving the original bleeding record and updating linked dates. Correcting a period start is different from reporting a new period.
- [x] Missing days remain unknown; partial logs do not teach a short period. Only an explicitly linked last bleeding day teaches duration. Cycle length remains the stated preference; history-based suggestions require acceptance.
- [x] One timeline drives period/ovulation estimates, phase shading, cycle-day context and approximate windows. Reported ovulation can shift the next estimate without fabricating a historical period start. It is still a suspected event, not a diagnosis.
- [x] Pregnancy, postpartum/breastfeeding and hormonal/unknown/recently stopped contraception suppress ordinary recurring cycle estimates. Sparse/stale anchors stop indefinite projection. Variable/unknown profiles show broader heuristic windows; these are not calibrated probabilities or contraceptive guidance.
- [x] Grace & Bloom is the default/authentication theme. Signed-in choices use the unified account preference store with local caching; stale cache reads cannot override newer choices. Shared burgundy text/accent tokens apply to Grace & Bloom.
- [x] Month/year sits between arrows. Cycle Data is a shared rounded gear control above the calendar opposite the tracking hint. The long estimates sentence and automatic first-day selection are removed. Today uses an independent dot.
- [x] Period drops, sage flowers and beige luteal circles/moons use consistent layers. Selection follows the marker silhouette with a gap. Predicted versus recorded events have different treatments and accessible labels. Moon progression is decorative, not measured physiology.
- [x] A padded outer calendar frame reserves space for future artwork with a dashed inner outline. No artwork is inserted there. The original image-only cross illustration component is restored below the verse.
- [x] Journal/Faith stay out of the left menu; Journal retains its top-right entry. Insights follows Cycle Settings. Direct Journal/Faith routes offer a calendar exit.

## Persistence and recovery

- [x] Network workers and short storage transactions use separate account/cross-tab locks. Saves remain atomic while HTTP is pending. Sent operations retain their identity; subsequent edits rebase after acknowledgment, with coupled-field conflicts preserved.
- [x] Storage opening can recover after failure. Loading retry reruns initialization; cloud retry reports success, failed or skipped. Initial hydration waits for the final download page before offering onboarding.
- [x] Check-ins, journals, reflections, cycle profiles and support use account-scoped transactional drafts (encrypted on native). Untouched forms hydrate; active drafts are retained. Changed saved versions require review instead of silent overwrite.
- [x] Bulk clearing freezes selections and invalidates stale reviews. Newly downloaded data requires a new review. Affected drafts are cleared and stale-generation draft writes are rejected, preventing silent resurrection after a reset.
- [x] Conflicts/action-required errors remain distinct on the calendar. Other entities can continue syncing. Draft conflicts have explicit review/discard/keep choices.
- [x] Foreground subscription checks preserve valid screens; existing deadlines still expire during an in-flight check. Cache-write failure cannot invalidate online access, and long expiry timers re-arm without locking early.
- [x] Billing waits for the canonical billing identity. Silent recognition uses the existing custom account; unrecognized receipts require the contextual 'I already subscribed' action. Server verification is always required. No standalone restore/refresh controls are reintroduced.
- [x] Support submission is successful only after server acknowledgment. Cleanup failure cannot turn acknowledgment into failure or erase a newer draft. Legacy support drafts migrate once. Account deletion separates server confirmation from best-effort cleanup.
- [x] Token renewals are shared. Sign-out invalidates late renewals and serializes credential storage, preventing old requests from restoring a session. Abandoned guidance requests abort. Export reads a fresh committed snapshot.
- [x] New cycle semantics are protected from silent removal by older clients. Legacy mutation IDs are retained as local migration provenance; new operations use the unified protocol's own IDs because legacy endpoint receipts are not interchangeable. Repeated migration reuses the created operations.

## Workflow and deployment behavior

- [x] Existing mobile EAS workflow is manual-only for every branch; simulator workflow remains manual. This repository has no ECS deployment workflow.
- [x] Existing infrastructure deployment triggers only for backend/infra/packaging/workflow paths. Client-only changes no longer start it. Tests remain enabled for PR review.
- [x] No SQL migration is required: new cycle metadata is stored in existing JSON documents. The changed API validator/consent response must deploy before using the updated client against dev. Manual merge triggers that necessary existing backend deployment.

## Verification and release boundaries

Automated verification covers the actual client engine, API and PostgreSQL-compatible database, including 260+ records, partial tracking, late acknowledgments, reset review, draft generations, account isolation, blocked uploads, consent enforcement and access deadlines. Browser interaction checks use a temporary local fixture with actual components and IndexedDB; the fixture and test-only context exports are removed before publishing.

- [x] Browser checks: no automatic selection after month changes; check-in draft survives close/reopen; skipped questionnaire resumes at its saved step without auto-reopening; completed questionnaire stays completed after reload; phone and wide layouts inspected.
- [ ] Actual iOS/Android device interruption, accessibility, storage-exhaustion and native encryption acceptance tests.
- [ ] Actual store purchases, renewals, refunds and OS authentication/recovery. RevenueCat must keep purchases with their original account; this client does not silently reconcile unknown receipts.
- [ ] Production app attestation remains a separately unresolved release item; no unconfigured attestation gate is introduced.
- [ ] Legal operator, age/audience decision, public HTTPS policy/deletion URLs, store declarations and mailbox/backup retention require actual operator/store configuration. No identity or age restriction was invented. No name is requested from users.
- [ ] Native builds remain paused/manual as requested. Existing native dependencies require an updated build before device acceptance testing.

## Validation recorded for this branch

- 104 automated tests passed.
- Expo lint passed without warnings; TypeScript no-emit passed.
- Static web export passed, including account-check and cycle-intro routes.
- The production-dependency Lambda ZIP passed extraction/import and preflight/authentication checks.
- Local browser checks passed on 390px and 1024px viewports, including typed questionnaire answers surviving skip/reload and completion remaining completed.
- No live sign-in, real store transaction, AWS deployment, native build or physical-device test was performed.
