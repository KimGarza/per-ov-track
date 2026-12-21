# Crimson Rhythm — cycle and pregnancy tracking

This is the shared implementation specification for menstrual, ovulation, prediction and pregnancy tracking, reviewed 2026-12-21 against the cycle-tracking changes merged from PR #152. Sections 1–8 describe intended behavior; section 9 explicitly identifies known implementation deviations. Journal editing, billing, login, broader architecture and unrelated UI are outside this review. The rules are application heuristics, not clinical diagnostic criteria.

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


## 8. Detailed low-level scenario reference

### 8.1 Source-of-truth and precedence

| Input | Interpretation | May change forecast? |
| --- | --- | --- |
| No record, blank day, mood/notes only | No cycle evidence | No |
| Neither, including irregular bleeding/discharge | Observed symptom only | No, unless explicitly reclassified |
| Unconfirmed legacy planned day | Plan, not an observation anchor | No |
| Reported menstrual spotting/light/normal/heavy | Actual user-reported bleeding; infer or associate with an episode | Only if eligible under the episode rules |
| Explicit First day | User's declared period start | Yes; adjacent start reconciliation still applies |
| Explicit Last day | Episode endpoint, not an independent new anchor; an eligible explicitly linked earlier start can supply evidence | May shorten or extend that episode, or establish linked reference |
| Suspected ovulation / stretchy mucus | User-reported sign; not confirmed physiological ovulation | Yes if eligible; strongest reported sign wins within its group |
| Estimated bleeding, ovulation or phase | Derived from references/settings | Never becomes an independent anchor without user confirmation |
| Pregnancy report | Date-specific report and explicit tracking decision | Only a tracking decision changes suppression, not the test result alone |
| Exclusion | Persistent visibility preference, not a deletion of an observation | Suppresses estimates only, without destroying cycle history |

Processing order: validate inputs and dates → reconcile pause segments and eligible anchors → derive episode dependencies → generate configured forward estimates → apply scope, actual-record precedence and exclusions → expose the same result to consumers. A fresh recalculation must not depend on generated data from a previous calculation. If an observation is removed, recalculate from the complete remaining set, not just the latest event.

### 8.2 Menstrual and ovulation edge-case matrix

Unless stated otherwise, examples use C=28, M=5, O=15, an effective December 1 onset, and a sufficiently late as-of date for all listed observations. Day offsets count elapsed calendar days (onset is day zero). All unreported gaps remain estimates, not actual entries.

| Scenario | Intended result |
| --- | --- |
| Empty new account or old account with no anchors | No estimates or artificial start, irrespective of account age. |
| First menstrual spotting on Dec 20 | Infer Dec 20; estimate Jan 3 ovulation and Jan 17 period. |
| First ovulation sign Dec 16 | Forecast subsequent period Dec 30 and following events only. No estimated earlier period. |
| Day 9 logged, day 10 marked First | Preserve both reports; retain day 9 effective onset unless user deliberately moves or creates a separate start. |
| First day and Last day same date | One-day reported episode; no extra estimated bleeding past the reported end. Configured duration stays unchanged. |
| Last day with earlier explicitly linked start | Use eligible linked earlier date as reference; no invented actual observations for missing dates. |
| Last-day link deleted or changed | Reassess the reference from surviving observations; no stale reference from deleted input. |
| Dec 1 and Dec 9 menstrual, no conflicting observations | Same episode by default; intermediate unreported days may be estimated bridges. |
| Dec 1, explicit end Dec 3, new bleeding Dec 9 | Explicit end constrains bridge; do not fill Dec 4–8 merely because another later bleeding day exists. Actual Dec 9 remains recorded; classify separately if applicable. See A2. |
| Dec 1 and Dec 16 isolated light/spotting | Preserve observed bleeding; no new onset under the early-evidence rule unless explicit First or another qualifying report. |
| Dec 16 isolated spotting marked First | Honor deliberate start; recalculate from Dec 16. Unmark First → fall back to Dec 1 if no other qualifying evidence. |
| Dec 16 normal/heavy, not uncertain | Qualifies as a new inferred onset outside same-episode window. |
| Dec 16 and Dec 18 light, Dec 17 genuinely unlogged | Infer Dec 16; Dec 17 estimated. Remove/change Dec 18 → reassess Dec 16 and remove dependent estimate if unsupported. |
| Dec 16 and Dec 18 but Dec 17 explicitly Neither or ovulation | No silent estimated bridge over a contradictory observation. Actual labels stay intact; independent qualifying evidence can still establish a new onset. |
| Early isolated light/spotting with regular-marking confirmation but no First | Keep actual report; confirmation of marking is not itself a First-day flag. Ordinary early-evidence requirements remain. |
| Later-than-early-window isolated menstrual report | Infer new onset unless explicitly related/uncertain without supporting evidence. |
| Several menstrual events within a week | Prefer same episode unless a deliberate distinct start is identified; never change default C/M/O. |
| Ovulation signs Dec 14, 16 and 18, stretchy only Dec 16 | Select Dec 16 as reference, while all reports remain visible; if several stretchy reports, newest eligible stretchy wins. |
| Ovulation sign deleted or changed to Neither | Re-select surviving eligible ovulation/menstrual reference. No stale forecast anchor. |
| Suspected ovulation shortly after menstrual onset | Atypical entry prompt where applicable; retain actual label. A weak contradictory ovulation inside a supported bleeding span does not win. |
| Earlier historical period logged after newer history exists | Fill only forward-projectable gaps until superseded by a later qualifying anchor; future forecasts remain anchored to newer eligible evidence. |
| Delete latest entire menstrual episode | Fall back to newest surviving qualifying event, or no forecast. |
| Change C/M/O | Recalculate future and historical estimates, not actual reports or configured values learned from history. |
| Disable predictions / suppress for selected contraceptive settings | Ordinary predicted markers and phases suppressed; actual data remains. |
| Cross month/year, leap day, daylight-saving changes | Use calendar-date arithmetic, not elapsed clock hours; ordering stays chronological. |

Thresholds: same-episode window is elapsed 0–max(9,min(M−1,19)); unusually early new periods use elapsed > same-episode window and ≤ min(20,max(9,C−4)). Explicit First is evaluated ahead of these thresholds. Ovulation grouping uses at most seven elapsed days from first report in group, splitting when a qualifying menstrual onset intervenes. These are configurable application heuristics, not medical cutoffs.

### 8.3 Calendar, prediction and deletion scenarios

| Scenario | Intended result |
| --- | --- |
| Month before first anchor | No backward prediction; show actual records if present. |
| Empty month after earlier qualifying anchor | Forward estimate where applicable; do not label data unavailable solely because no actual logs exist that month. |
| Current/previous/next cycle | Menstrual start through day immediately before next estimated or actual onset. Partial ovulation-only history has no fabricated earlier onset. |
| More than one actual start in a month | Separate non-overlapping ranges, not grouped by month. |
| End of forecast horizon or earliest available cycle | No further cycle navigation in that direction. |
| Remove one estimate | Persistent date/type exclusion. Another estimate cannot resurrect the same excluded date/type until explicit refresh. |
| Remove entire predicted cycle | Suppress its range of estimates and phases; omit purely predicted ranges. Keep any actual-backed range even if its start is inferred. See A1. |
| Confirm estimated day/period-to-date | Only eligible past/today date(s) become actual markings; no unrelated observations overwritten. |
| Remove actual marking | Remove cycle field and dependent references; underlying mood, symptoms, notes, reflection and private journal remain. |
| Change actual marking to Neither | Keep unrelated fields; no old marking as anchor; suppress applicable removed prediction. |
| Explicit refresh | Clear exclusions and recompute from remaining inputs; do not revive erased records or modify configured timings. |
| Repeat refresh without input change | Updated state remains disabled until relevant input changes. |
| Free-standing legacy future plan becomes past | Remains unconfirmed until explicitly confirmed; no automatic promotion. |
| Partial cycle-data clear | Remove affected cycle observations, linked references and relevant settings/report data, leave unrelated writing and data outside scope intact. Pregnancy decision/status must reconcile to surviving evidence. See A4. |
| All cycle-data clear | Remove cycle markings, pregnancy state, reference dates and exclusion/refresh state; preserve unrelated journal and preferences under cycle-only clear. |
| Account deletion | Existing account-linked deletion lifecycle owns removal; no separate cycle-engine database. |

### 8.4 Pregnancy and pause state-transition scenarios

| Initial state / action | Intended resulting state |
| --- | --- |
| Normal tracking → late, keep tracking | Dated late report retained; prediction behavior unchanged. |
| Normal → late, pause | Pending; no routine estimates or phases on or after chosen report date. |
| Pending → negative or unclear test, keep tracking on same report date | Correct/remove erroneous pause; explicitly saved test remains. |
| Pending → negative or unclear test, resume later | Preserve historical pause from its beginning through day before resumption; new estimates may use earlier reference. |
| Pending → qualifying actual menstrual/ovulation after pause | End effective pause day before fresh eligible anchor; forecast from fresh anchor. Neither or unconfirmed plan alone cannot resume. |
| Same-day log as pause | Not an automatic resume; later eligible anchor or explicit correction is required. |
| Auto-resumed pending → remove/change supporting new anchor | Re-evaluate remaining eligible anchor(s); restore pending suppression if none remain. |
| Positive test, not yet / unsure | Pending, not confirmed pregnancy; report and selected result retained. |
| Positive test, explicitly pregnant | Confirmed pregnancy mode; no ordinary forecasting until valid exit; celebration only on explicit transition. |
| Pending starts Dec 15; user records positive test/confirmation on Dec 12 | Reconcile report and interval in chronological order or save historical observation alone; never submit confirmation date earlier than pause start. See A3. |
| Correct older report after later pregnancy decisions | Preserve newer independent state unless intentionally correcting its supporting decision; keep report and active status consistent. |
| Remove an active pregnancy confirmation report | Reconcile pregnancy status to earlier surviving pending evidence, otherwise remove mistaken confirmation. |
| Confirmed pregnancy → new menstrual or suspected ovulation entry | Actual observation retained, not automatic resumption. |
| Confirmed → ended, date known, wait | Close pause inclusive of outcome date; no ordinary forecast until fresh eligible anchor after date. |
| Confirmed → ended, known date, return estimate | Optional tentative single return estimate; no routine fertility prediction before fresh anchor. |
| Confirmed → ended, date unknown | Close based on report day as recorded boundary, not a fabricated actual outcome date; wait for fresh anchor. |
| Confirmed → birth / postpartum | Continue suppression until explicit resume; optionally retain birth date. |
| Postpartum → resume | Close postpartum interval; await fresh qualifying observation strictly after boundary. |
| Clear pregnancy report/test date within surviving pause | Reconcile interval from remaining evidence; never silently retain a confirmed pregnancy solely on a removed confirmation. See A4. |
| Test correction versus another test | Replace selected observation or append separate date-specific observation; do not duplicate merely on reopening. |
| Invalid/reversed/future actual date | Reject invalid write without deleting previously saved data; a future provider-estimated due date is permitted. |
| Legacy undated pregnancy/postpartum or dated test | Honor existing suppression/report until deliberately transitioned; no duplication on read. |

### 8.5 Technical invariants and review boundaries

- Dates and record types are validated before saving. Day marking and observation kind agree; explicit future logging is unavailable, with legacy plans kept separate. Timing settings are bounded; invalid timing must not produce an unbounded loop.
- Forecast and observed entries must remain distinguishable in all layouts and calculations. A derived onset is a reference with uncertain timing, not a saved First-day flag.
- Dependencies are reconstructed on every relevant change. The newest eligible event supersedes earlier projections forward only. Clearing an anchor must not resurrect a stale independent copy of that anchor in profile settings or an end-date link.
- A pregnancy interval is inclusive at both ends if closed, or open-ended otherwise. Stored intervals are ordered and non-overlapping. The server requires a confirmedOn date inside its interval. Only an unresolved pending interval is eligible for evidence-based automatic resumption.
- Prediction exclusions suppress dates without erasing actual logs. If an actual-backed range also contains excluded estimates, those observations must still be accessible through Cycle view.
- Owner isolation, existing storage format and existing sync generation/revision behavior are retained. No UI audit, full concurrency audit, medical validation, production infrastructure/security review or end-to-end device certification is implied by these low-level checks.

## 9. Low-level audit results (2026-12-21)

Review source: exact merged PR #152 implementation on dev (commit 93ae8268a6d8a2096b6743578cd40bfe41385930; dev merge had identical files). Pure calculation spot checks used a temporary copy of the source, not new committed tests. Pregnancy transitions and reset validation were traced in source only; no live account data was modified.

### Verified calculation paths

- Empty data → no forecast.
- First menstrual spotting Dec 20 → inferred start Dec 20, next period Jan 17 (default timing).
- Removing explicit First from isolated early spotting Dec 16 → correctly reverts to Dec 1 anchor.
- Pending pause Dec 12 → no projected phases/markers on or after pause; previous estimates retained.
- New actual eligible menstrual entry Dec 19 → resumes from Dec 19, next estimated period Jan 16, prior pause gap retained.
- Confirmed pregnancy Dec 12 with actual bleeding reported Dec 19 → remains pregnancy mode, no new forecast.

### Open findings (not fixed in this documentation change)

| ID | Severity / evidence | Reproduction and actual result | Required correction |
| --- | --- | --- | --- |
| A1 | High — reproduced in pure model | Dec 1 actual menstrual report without First, then remove estimates for its Dec 1–28 cycle. `cycleSchedule` treats inferred onset as `range.recorded=false` and removes its range. Actual record survives storage, but the actual-backed range disappears from Cycle view. | Track observation-backed range separately from explicit onset status. Filter only truly estimate-only ranges. Keep actual history accessible without restoring excluded estimates. |
| A2 | Moderate — reproduced in pure model | Dec 1 menstrual, Dec 3 explicit Last day, Dec 9 menstrual. Dec 4–8 are incorrectly estimated as bleeding: bridge generation ignores explicit episode end, and the final bridge pass overrides the timeline end restriction. | Respect reported end during bridge derivation and final application; retain subsequent actual bleeding and classify its evidence separately. |
| A3 | High — source-confirmed invalid write path | Active pending interval starts Dec 15. On historical Dec 12, a user confirms a positive test. `PregnancyMenu.startPause` can preserve old.from=Dec 15 yet set confirmedOn=Dec 12; server `validTrackingPause` rejects that invalid order. | Reconcile earlier decision against existing intervals before writing; either construct a valid dated interval or update historical report only. Do not trigger a false celebration when no status transition was accepted. |
| A4 | High — source-confirmed inconsistent state path | Pending in November, confirmed in December; clear December cycle data without clearing November start. `unified-sync.mjs` may remove the confirmation date/report but keep the active pause status pregnant and the pregnant flag. Forecast suppression can remain despite removing the supporting confirmation. | Reconcile dependent pause status and pregnancy flags with surviving report evidence during scoped clear (retain unrelated earlier pending history where supported). |

No critical data-destruction or nonterminating-calculation issue was identified in the reviewed paths. This is not a guarantee that every possible input is safe. The high findings affect access to cycle history, valid pregnancy writes and prediction suppression. They should be corrected before release; this document records them separately from the intended rules, and no application logic changes or tests were added by this review.
