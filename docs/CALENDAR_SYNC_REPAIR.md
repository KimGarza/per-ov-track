# Calendar and synchronization repair

This replaces the user-facing conflict workflow and the cycle questionnaire introduced in PR #77. No automatic mobile build or deployment trigger is added. Changes are intended for a manual merge into dev.

## Requested interface changes

- [x] Luteal marker is a circular disc with an integrated waxing/waning crescent, quarter, gibbous and full progression. This is decorative cycle progress, not astronomical or measured hormone data.
- [x] Today uses the theme calendar text color (burgundy in Grace & Bloom), regardless of cycle marking; today's dot and explicit selection remain independent.
- [x] Calendar/account sync controls, device/cloud comparisons, conflict prompts and diagnostics removed. Export controls and the unused export component removed from both account paths.
- [x] New goal questions and cycle questionnaire removed, including its automatic entry/resume paths. Existing records/preferences remain; cycle length, menstrual duration and ovulation day are directly editable.
- [x] Current-cycle dates edit immediately, with a seven-day fallback for unknown boundaries. Older history retains Edit; future check-ins show only the restriction message.
- [x] Clearing current records supports ovulation-only history and shows a date range. Empty history says Nothing logged yet. Month thumbnails use fill and date-range highlighting across every included month.
- [x] Free access notice opens Subscription/Billing and is absent for active subscribers. Existing 72-hour server deadline, route guards, offline deadline and account identity controls remain enforced.
- [x] Journal empty-string rendering defect fixed. A safe screen fallback keeps internal exceptions out of the production UI.
- [x] Full month/year fits mobile calendar navigation. Opening or changing months never selects a day.

## Audit repairs

- [x] Legacy cloud-version selection never rolls back a newer downloaded revision; prior conflicts recover automatically against the latest snapshot.
- [x] Shared semantic normalization and merge rules are used by server and client. Independent settings fields merge; missing/default bookkeeping values are normalized.
- [x] Overlapping fields follow the latest submitted explicit save in server acceptance order, never device timestamps. Both alternatives are retained privately for 90 days in sync_recovery. This has no user-facing conflict interface. Deletions take precedence over stale edits; clearing scrubs recovery content in scope.
- [x] Invalid/protocol-rejected operations are retained internally and isolated so unrelated uploads continue. A new valid explicit edit can replace the blocked operation.
- [x] Related local edits have a batch identity; the server applies the batch in one transaction and records idempotent child/batch receipts. A rejected batch rolls back all children.
- [x] Confirmed clearing supersedes affected pending/conflicting versions without requiring them to upload first. Newly downloaded records still require confirmation of the actual changed deletion scope. New explicit edits made during an in-flight local reset are rebased to its resulting generation instead of disappearing.
- [x] Full nested reflection, diary style and confirmation validation; coherent clinical marking groups; consistent cycle/menstrual/ovulation constraints.
- [x] Safe reconciliation remains available after old base history is compacted; pending edits do not expire.
- [x] Drafts merge untouched fields from fresh records while preserving active local fields. Reset-invalidated drafts are discarded in scope. No manual sync-review step.
- [x] Network state events trigger recovery on Android/iOS/web; browser tabs notify each other without sharing network workers.
- [x] Native persistence now stores encrypted partitions and updates only changed partitions in a SQL transaction. Durable legacy envelopes migrate on first successful write. Account history hydration uses one pass rather than repeatedly cloning every record.
- [x] Date-range logging has explicit first-to-last/ongoing/unknown semantics; first/last markers round-trip through the same protocol as daily logging.
- [x] Scoped clearing removes corresponding settings anchors. Historical calendar phases use the applicable historical starts; outside-pattern bleeding does not create an ordinary anchor.
- [x] Supported 15–90 day inputs are handled consistently in statistics. Configured lengths remain authoritative; sparse logging never creates synthetic reported starts or ends.
- [x] Safe user-facing failures are separated from developer console/server diagnostics. No tokens or health/journal payloads are logged. Rendering failures have a safe retry screen; cloud-check is development-only.

## Supplied artwork

The original alpha PNGs from the user’s added-images commit (4cdef61) are used unchanged:

| Asset | Placement |
| --- | --- |
| left-side.png | Calendar left border; mirrored at right, locked to card bounds |
| top-left-corner.png | Verse/cross card upper-left corner |
| bottom-right-corner.png | Verse/cross card lower-right corner |
| accent.png | Title accent where space permits |
| horizontal_line.png | Calendar separator |
| cross_xparent.png | Image-only bottom cross section |

Art layers cannot intercept taps. Corner/title/cross assets retain aspect ratio; the narrow side/divider assets stretch only within their border slots. No image generation or recoloring was performed.

## Rollout and evidence

Migration 013 creates the private recovery table and its RLS policy/index. Deploy the API/migration before distributing the updated client; automatic mobile builds remain manual-only. expo-network requires the updated dependency install and a rebuilt custom development client/native binary. Ordinary frontend-only pushes still do not deploy infrastructure.

Automated validation includes existing suites plus regression checks for stale cloud versions, isolated invalid operations, atomic batch rollback/replay, old offline base recovery, deletion authority, partial reset anchors, reset/edit races, schema validation, semantic merging, private diagnostics, historical cycles, and recent/future day rendering. The native storage adapter is exercised against actual SQLite and authenticated encryption with an Expo adapter stub, including failure rollback, fresh-process reload and changed-partition write counts for 1,000 records.

Real browser checks cover mobile/wide layouts, absence of automatic selection/conflict/questionnaire controls, draft reopening, future restrictions, journal rendering and simple settings. Native OS/module behavior, actual device termination/storage exhaustion, physical multi-device sessions and real store transactions remain release verification on actual devices. No production performance or clinical accuracy claim is made.

Validation completed: 121/121 automated tests; lint without warnings; TypeScript; static web export; packaged Lambda import/OPTIONS/authentication checks; mobile and wide Chromium interaction checks with no runtime errors. Physical-device and actual-store checks remain as stated above.
