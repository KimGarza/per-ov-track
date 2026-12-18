# How Crimson Rhythm tracks and predicts cycles

## What the user records

Setup collects explicit Cycle Data settings, including cycle length, period length, and an optional expected ovulation day. A user can enter a last period start or an ovulation date in settings and record observed starts, bleeding positions, and ovulation on the calendar. Spotting, discharge, symptoms, mood, and written notes are separate observations. A predicted day becomes a logged day only through an explicit user action.

The app reads calendar days in local date-only form. Period start and ovulation lookups use confirmed observations through today and exclude pending days. A marked date takes precedence over an estimate on that date. A first check-in can orient Cycle view, but supplies no period-start prediction anchor.

## How the forecast works

- The calendar uses the **configured cycle length and period length**. It never replaces either setting with a historical average or recent trend. Insights computes separate statistics from confirmed history.
- The latest confirmed or settings-entered period start anchors the forecast. With only a period anchor, the next projected period starts one configured cycle length later. With a logged or settings-entered ovulation at or after the latest start, the first projected period starts 14 days after that ovulation. Later projected cycles repeat at the configured interval.
- In each cycle, an observed ovulation takes priority. Otherwise the forecast uses the configured ovulation day, or derives a default from the configured cycle length and period length. The predicted bleeding span uses the configured period length. Neither forecast alters the underlying observation.
- The calendar shows uncertainty windows of 3 days each side for regular settings, 5 days when regularity or cycle length is unknown, and 7 days for variable timing or an approximate last period. Predictions stop when the most recent start or ovulation reference is more than two configured cycle lengths old. Date marks for predicted bleeding and ovulation are displayed only on future days.
- Disabling predictions, invalid lengths, pregnancy, postpartum or breastfeeding, and the applicable hormonal, stopped, or unknown contraception modes suppress the period and ovulation forecast.

## Editing and deletion

Moving a confirmed start reassigns its anchor through the explicit start-date action. Editing or deleting a marker recomputes the forecast from the remaining confirmed dates and the current settings. Removing the latest anchor falls back to an earlier valid anchor if one remains. If an explicit setting pointed to a deleted marker, sync removes that stale reference. Without a valid anchor the app cannot forecast period dates.

Calendar views read the same tracking records and settings. Offline changes enter the sync queue and replay with revisions and reset generations. Clearing cycle-only data preserves journal and reflection content. Forecast markers are estimates and should not be used to confirm ovulation or for contraception.

Implementation entry points are [cycleModel.ts](utils/cycleModel.ts) for the forecast, [cycleInsights.ts](utils/cycleInsights.ts) for historical statistics, and [CycleDataProvider.tsx](components/CycleDataProvider.tsx) for logging.
