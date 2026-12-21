# Crimson Rhythm — cycle and pregnancy tracking

This is the shared implementation specification for menstrual, ovulation, prediction and pregnancy tracking. It replaces the previous explicitly-marked-start-only forecast. Journal editing, billing, login and unrelated UI are outside this change.

## 1. Data contract

- One owner-scoped, date-only record per day. Its primary cycle marking is menstrual, suspected ovulation, or neither. Neither can contain independently selected bleeding and discharge. Mood, symptoms, notes, private journal and reflections are independent of the marking.
- Menstrual observations store the actual reported intensity (spotting, light, normal or heavy), optional first/end markers, optional explicitly supplied start association, and optional anchor-confidence choice. Both first and last can be recorded on the same day. Ovulation observations store the optional mucus type and anchor-confidence choice. A suspected ovulation report or stretchy mucus is not proof of ovulation.
- Estimates, inferred episode boundaries and phases are derived from current records, never stored as actual bleeding or ovulation. Inferred dates remain estimated even after the date passes. Confirming a particular prediction explicitly records it; no date becomes confirmed simply because time passed.
- Existing settings are authoritative for cycle length C, menstrual duration M and expected ovulation day O. Never automatically learn or overwrite C/M/O from observations. Statistics are informational. Default C=28, M=5, O=15. Validation retains C=15–90, M=1–20 and M<C, O>M and O<=C.
- New account-scoped settings fields: predictionExclusions (date/range and optional kind), predictionRefresh (fingerprint of relevant saved input), trackingPauses (dated pregnancy/uncertainty/postpartum intervals), pregnancyReports (date-keyed decisions and test observations), pregnancyTests (legacy dated reports). New day fields: anchorDecision and periodEnd. All optional for compatibility; old records remain readable. These use the existing unified JSONB documents, revisions, queue and owner isolation, not new parallel tables or an independent prediction database.
- Forecast math uses local calendar dates. Future dates are view-only for logging; hiding a future estimate is a preference, not a future observation. Older existing records remain accessible. Navigation starts at one year before account creation month, not a rolling limit.

## 2. Anchor and episode decision tree

```text
NO QUALIFYING CYCLE HISTORY
├─ Nothing or only mood/notes/symptoms/Neither → no forecasts
├─ User-entered last period/ovulation in settings → usable reference
├─ First menstrual observation (even menstrual spotting)
│  ├─ Explicit First day → reported start
│  ├─ Known earlier start supplied with last-day report → use linked evidence
│  └─ Otherwise → infer onset from the earliest qualifying menstrual day
└─ First suspected ovulation → forecast forward; no invented earlier period

NEW/EDITED MENSTRUAL OBSERVATION
├─ During confirmed pregnancy/postpartum → observation only; pending mode resumes at a qualifying new anchor
├─ Marked First day
│  ├─ Near another qualifying start → Keep, Move, or Log separate
│  ├─ Earliest adjacent inferred onset (within 2 days) → keep inferred onset
│  │  unless user deliberately identifies a separate period
│  └─ Otherwise → explicit anchor overrides ordinary timing heuristics
├─ Days 1–10 of last menstrual onset (0–9 elapsed; longer configured periods may extend this)
│  ├─ Part of same episode by default → no new anchor
│  ├─ Missing dates between supporting observations → estimated bridge
│  └─ Contradictory recorded day → preserve it, never overwrite
├─ After the episode, through 20 elapsed days or configured cycle length minus four (whichever is earlier): unusually early
│  ├─ Normal/heavy flow, not marked uncertain → inferred new onset
│  ├─ Two menstrual reports adjacent or with one unlogged day → inferred onset
│  │  └─ Intervening no-observation date → dependent estimated marker
│  └─ Single light/spotting or uncertain unsupported report → keep as observation
│     and retain previous forecasting anchor
└─ After the unusually early interval → infer new start from menstrual observation, unless uncertain and unsupported
   (these are application heuristics, not clinical definitions or diagnoses)

NEW/EDITED OVULATION OBSERVATION
├─ During confirmed pregnancy/postpartum → observation only; pending mode resumes at a qualifying new anchor
├─ Observations within 7 elapsed days of the first in an episode
│  ├─ Prefer newest report with stretchy mucus when present
│  ├─ Otherwise choose newest eligible report
│  └─ Uncertain report needs support; do not treat mucus as proof
├─ Suspected ovulation inside an episode with later menstrual evidence
│  ├─ Stretchy report can be a provisional forecasting reference
│  └─ Weaker contradictory report does not displace menstrual episode
└─ Later qualifying report → realign subsequent estimates

ANY EDIT, REMOVAL OR SETTINGS CHANGE
├─ Re-derive anchors, bridges, cycle ranges and phase dates from surviving inputs
├─ Remove a first-day label from atypical isolated spotting
│  ├─ Other qualifying evidence? → keep inferred onset
│  └─ No → return to prior qualifying reference
├─ Delete an observation → remove its dependent bridges and stale linked references
├─ Delete a whole episode → use preceding qualifying anchor, if any
└─ No remaining anchor → no ordinary forecast
```

Examples:

- December 9 menstrual bleeding, December 10 marked first: infer December 9 as effective onset while preserving the explicit report unless the user identifies a separate episode.
- December 1 first, December 16 solitary spotting marked First day: a deliberate first date can move forecasts. Removing that flag leaves solitary early spotting and falls back to December 1.
- December 1 first, December 16 and 18 both menstrual, 17 unlogged: December 16 qualifies and 17 is estimated, not logged. Changing the 18th to Neither removes support for the inference if the 16th no longer qualifies independently.
- December 1 first, December 9 menstrual bleeding: same episode. Missing dates between the logs can appear estimated; correcting December 9 to other bleeding removes the extra bridge, leaving only regular configured estimates.
- December 1 onset, December 16 ovulation, then separate qualifying December 22 menstrual onset: reset from December 22, using the configured cycle length. Never assume every weekly report is a new cycle.
- Clearly atypical check-ins prompt to distinguish regular menstruation/ovulation, irregular symptom or uncertainty. A known previous end is described as logged only when actually recorded. Otherwise the UI refers to the last qualifying reference.
- Earlier Neither bleeding without discharge can be explicitly identified as this period's start at check-in. No silent reclassification of spotting. When multiple observations conflict, retain the actual primary label; the existing database does not have two independent primary cycle labels on a single day.

## 3. Forecast

```text
Qualifying menstrual onset P
├─ Estimated ovulation = P + O − 1
└─ Estimated next menstrual onset = P + C
Qualifying suspected ovulation V
└─ Estimated next menstrual onset = V + C − (O − 1)
New qualifying actual anchor → subsequent forecasts realign from it.
```

- With default settings a menstrual onset Dec 20 projects ovulation Jan 3 and next period Jan 17. An independently logged ovulation can realign the next estimated period. The interval is configurable, not a hard-coded 14 days.
- Project only forward from usable reference dates. Earlier historical entries create estimates forward until a later anchor supersedes them. Never extrapolate backwards from the newest entry to an otherwise unknown month.
- Unlogged past estimates stay estimated, not confirmed. An actual daily marking takes precedence. Explicit end restricts the predicted bleeding span for that episode, never the typical settings.
- Default forecast horizon: end of the sixth future calendar month. Warn for stale anchors (>2 configured cycles) and farther-out projections rather than pretending certainty. Existing regular/unknown/variable uncertainty windows are ±3/5/7 days. Actual dates remain untouched by estimates.
- Menstrual-to-menstrual cycle ranges end the day before the next onset. Ovulation-only history starts with a partial cycle until the first estimated or recorded menstrual boundary. No overlapping ranges and no imaginary preceding period. A no-anchor first check-in can orient the list, but isn't a cycle start.
- Month, Day-by-day, Cycle and Insights use the same schedule. Earlier available months without actual or forward-projectable data show No logged cycles; individual empty days have no filler. Month navigation uses the account-relative floor. Available predicted future cycles can be navigated; arrows disable when there is no available preceding/following cycle.
- Logged stretched/egg-white mucus adds a small inner flower outline, with theme color fertileMucusOutline; the calendar legend and agenda distinguish this reported sign from an estimate. The outline is not a guarantee of fertility.

## 4. Prediction controls and persistent exclusions

```text
LONG PRESS MARKED OR ESTIMATED DATE
├─ Predicted, today or earlier
│  ├─ Confirm predicted day → explicitly record this day
│  ├─ Confirm estimated period to date → record eligible past/today bleeding dates
│  ├─ Remove predicted day → store date/type exclusion
│  └─ Remove predicted cycle → store range exclusion for estimates and phases
├─ Predicted, future → removal options and view only; no logging
└─ Logged, today or earlier
   ├─ Remove logged day → confirmation → keep mood/symptoms/notes/journal
   └─ Remove logged cycle marking → confirmation → remove associated episode
      observations only, preserve other content
```

- Day editor exposes explicit confirm/remove actions as well. Confirming a menstrual estimate does not automatically confirm ovulation. Existing actual or contradictory observations are not overwritten by a bulk prediction confirmation.
- Exclusions persist through ordinary edits/settings changes. They suppress matching date/type or date range even when another forecast would generate it. Adjacent compatible exclusions merge. Removing a logged marking also excludes that date so it does not immediately reappear as an estimate.
- Settings > Update predicted cycles explicitly resets exclusions and re-derives estimates from the current record set. It says Updated and disables while the input fingerprint remains unchanged. Relevant cycle observation/settings edits or new exclusions enable it again. It never deletes actual logs or resets user C/M/O.
- No local estimate cache is a second source of truth. The mathematical schedule still knows hidden boundaries so hiding an estimated cycle cannot extend the prior cycle. Entirely hidden estimated ranges are omitted from cycle navigation.

## 5. Pregnancy, missed period and return to tracking

```text
NEITHER → Missed period · / Possible pregnancy
├─ I'm late
│  ├─ Show expected date / relative lateness where supported
│  ├─ No reference → say no estimate available
│  ├─ Pause predictions → pending tracking status
│  └─ Keep tracking → no pregnancy assumption
└─ Pregnancy test taken (select actual test date)
   ├─ Positive
   │  ├─ Ask whether multiple tests or clinician confirmation
   │  ├─ Yes, I'm pregnant → confirmed pregnancy tracking
   │  │  ├─ Save status → one celebration for this explicit action
   │  │  ├─ Select 1 of 100 separate KJV encouragement readings
   │  │  └─ Continue or dismiss → optional pregnancy details
   │  ├─ No, not yet → pending; suspend estimates
   │  └─ I'm not sure → pending; suspend estimates
   ├─ Negative → explain uncertainty if early; explicit keep tracking or pause
   └─ Unclear/invalid → not a negative; explicit keep tracking or pause

PREGNANCY ICON (left of Cycle Data button; all calendar layouts)
├─ Pending → review result, explicitly resume if not pregnant, or confirm pregnancy
├─ Pregnant → optional conception, last period, provider-estimated due date
│  ├─ Baby was born → postpartum pause; record known birth date
│  ├─ Pregnancy ended → compassionate wording, no forced explanation
│  │  ├─ Known date or unknown
│  │  ├─ Wait for next logged cycle (default)
│  │  └─ Optional tentative return estimate (known date only)
│  └─ Close → no unsaved date edits applied
└─ Postpartum → explicit resume; wait for fresh cycle anchor
```

- A late period, test report or fertility sign alone does not diagnose anything. One positive home test can be meaningful; multiple tests or a clinician visit are not required to opt into pregnancy tracking.
- Pending mode preserves actual observations and estimates before the selected pause date. It suppresses every forecast marker and phase from that date onward, including calendar ranges and Insights.
- A fresh qualifying menstrual/ovulation anchor strictly after the pause automatically closes the effective pause the day before that anchor. This is derived from surviving evidence rather than independent stored resume data; deleting or correcting the anchor can restore the pause. Confirmed pregnancy and postpartum do not auto-resume.
- Explicit keep tracking on the same date corrects a mistaken pause. Explicit later resumption retains the prior blackout and may reuse the earlier reference for new estimates from the resume date onward.
- The Neither row has three theme-consistent choices: Bleeding, Discharge and Missed period / Possible pregnancy. Completed reports are selected and show saved answers beneath, with date-specific correction or removal; test dates are distinct from report dates, confirmed pregnancy records its confirmation-report date for explicit corrections and an explicit additional test is separate from correcting one. Choices wrap horizontally; submenus use the shared Back control and nested modal history.
- Pregnancy reports use the account-scoped settings document keyed by check-in date, merge independent dates, and retain existing legacy tests until edited. Reset ranges include report and test dates; the day-by-day list does not expose legacy private diary text.
- Confirmed pregnancy/postpartum pause blocks new routine cycle estimates while preserving pre-pause history. Dated pause boundaries prevent pre-pregnancy anchors from generating new cycles after the outcome. Legacy undated pregnancy/postpartum flags remain recognized until a user explicitly enters or ends dated tracking. Contraceptive suppression and the existing prediction toggle remain respected.
- Pregnancy dates are optional; no inferred conception or provider due date is saved as fact. Dates must be valid and in sensible order; a future provider EDD is permitted. No reason for pregnancy ending is required. No congratulatory repeat on reopen or after ending.
- After loss, return varies; an optional estimate uses approximately four weeks after the known end, with a window extending to eight weeks. This is a tentative menstrual return indication only, not a fertile-window estimate or promise. No routine cycle forecast is resumed until a fresh qualifying logged anchor after the pause. Unknown end date offers wait-for-anchor rather than inventing a date.
- Birth/postpartum and breastfeeding legacy settings retain suppression until user explicitly chooses to resume. Actual pregnancy/postpartum observations stay recorded. Historical statistics must not span a pregnancy interruption as a normal cycle.
- For uncertainty or concerning symptoms, users should seek appropriate clinician advice. Predictions cannot be used as contraception or proof of ovulation/pregnancy.

## 6. Implementation map and retention

- utils/cycleAnchors.ts: single deterministic extraction of menstrual and ovulation episode evidence, inferred onsets, bridge support and dated pause segmentation.
- utils/cycleModel.ts: existing schedule and timeline refactored to consume those anchors; forecast horizon, cycle ranges, estimated phases, exclusions and pause handling.
- utils/predictionActions.ts: persistent exclusion merging, predicted episode bounds, input revision fingerprint.
- utils/cycle.ts, utils/onboarding.ts, src/services/cycleSync.ts, components/CycleDataProvider.tsx: record types, backward-compatible serialization, sync writes, explicit confirmation and removal actions.
- server/api/sync-validation.mjs, sync-rules.mjs, unified-sync.mjs: allow and validate new optional fields, keep marking groups atomic during conflict reconciliation, remove stale settings references with day changes, scope reset to cycle data and scrub superseded sensitive settings history. Existing account export reads owner-scoped sync documents. Account deletion continues to remove the owner-scoped data through the current deletion lifecycle.
- components/DayEditor.tsx, PeriodTiming.tsx, CycleEditor.tsx: menstrual flow/timing and atypical entry decisions, pregnancy entry point. CalendarGrid, CalendarAgenda, CalendarDayActions, CycleSettings, InsightsContent and home share the same calculations. PregnancyMenu manages the dated status; data/pregnancy-verses.json is the separate encouragement catalog.
- No database-wide data reset, additional environment-only behavior or new test files. Existing assertions that explicitly required the removed behavior (e.g. rejecting a reported spotting start) are aligned with this specification; unaffected tests remain.

## 7. Review scenarios

Empty and Neither-only accounts; setup date; first spotting explicitly menstrual; inferred day before an explicit date; first/last same date; last-day linked start; atypical single vs paired reports and removing dependencies; competing mucus reports; conflicting actual markings; separate periods in one month; cross-month/year/leap day dates; historical gaps; changing settings and deleting newest anchor; persistent exclusions and explicit refresh; future view-only; past estimate confirmation and note preservation; no current cycle after pregnancy; paused/confirmed/negative/unknown pregnancy statuses; optional pregnancy dates and corrections; pregnancy end and postpartum return; offline queue, account isolation, reset and export. Assess on device and via existing PR CI before release.

Medical context: NHS, Miscarriage (https://www.nhs.uk/conditions/miscarriage/) and UHB, After a first-trimester miscarriage (https://www.uhb.nhs.uk/media/mqjzwhl/after-a-first-trimester-miscarriage-gynaecology-pi.pdf) describe variable period return; timings in this application are heuristic estimates, not clinical guidance.
