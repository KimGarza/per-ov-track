import { useState } from "react";
import { View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { SymbolView } from "expo-symbols";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";
import { EditSheet } from "./EditSheet";
import { ActionButton } from "./ActionButton";
import { ThemedInput } from "./ThemedInput";
import { Text } from "./Themed";
import { addDays, daysBetween, parseDate } from "@/utils/cycle";
import { cycleSchedule } from "@/utils/cycleModel";
import { effectiveTrackingSettings } from "@/utils/cycleAnchors";
import { pregnancyReportForDay, type CycleOnboarding, type PregnancyReport, type PregnancyTest, type TrackingPause } from "@/utils/onboarding";
import verses from "@/data/pregnancy-verses.json";

type Stage = "home" | "late" | "test" | "positive" | "negative" | "celebrate" | "details" | "outcome";
const active = (s: CycleOnboarding) => s.trackingPauses?.find(p => !p.through);
const replaceActive = (s: CycleOnboarding, next: TrackingPause) => [...(s.trackingPauses ?? []).filter(p => !!p.through && p.from !== next.from), next].sort((a,b) => a.from.localeCompare(b.from));
const dateLabel = (d: string) => parseDate(d).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

export function PregnancyIcon({ color, size = 23 }: { color: string; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Circle cx="10" cy="3.6" r="2.3" fill={color}/>
    <Path d="M9 7 Q13 7 13.5 11 Q18.5 11.5 18 16 Q17.5 18 14 18 L14 22 L11.5 22 L11.5 17 L9.5 17 L9.5 22 L7 22 L7 14 Q5 13 6.5 10 Q7 7 9 7Z" fill={color}/>
    <Path d="M10 10.5 Q11 14 15.5 14.5" stroke="#ffffff" strokeOpacity={0.7} strokeWidth={0.9} fill="none" strokeLinecap="round"/>
  </Svg>;
}

export function PregnancyMenu({ day, onClose, reportMode = false }: { day: string; onClose: () => void; reportMode?: boolean }) {
  const { data, onboarding, changeTrackingSettings } = useCycleData();
  const { styles: g, theme } = useAppTheme();
  const today = useToday(), effective = effectiveTrackingSettings(data, onboarding, today), existing = active(effective);
  const savedReport = pregnancyReportForDay(onboarding, day);
  const savedTests = savedReport?.tests ?? (onboarding.pregnancyTests ?? []).filter(t => t.day === day);
  const legacyPostpartum = !existing && !onboarding.trackingPauses?.length && (onboarding.postpartum || onboarding.breastfeeding);
  const legacyPregnant = !existing && !onboarding.trackingPauses?.length && (onboarding.pregnant || onboarding.pregnancyIntent === "pregnant");
  const [stage, setStage] = useState<Stage>(!reportMode && (existing?.status === "pregnant" || legacyPregnant || existing?.status === "postpartum" || legacyPostpartum) ? "details" : "home");
  const [result, setResult] = useState<PregnancyTest["result"]>(savedTests.at(-1)?.result ?? "positive");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [testDay, setTestDay] = useState(savedTests.at(-1)?.day ?? day);
  const [testIndex, setTestIndex] = useState<number | undefined>(savedTests.length ? savedTests.length - 1 : undefined);
  const [conception, setConception] = useState(existing?.conception ?? "");
  const [dueDate, setDueDate] = useState(existing?.dueDate ?? "");
  const [lastPeriod, setLastPeriod] = useState(existing?.lastPeriod ?? "");
  const [outcome, setOutcome] = useState<"ended" | "postpartum">("ended");
  const [outcomeDay, setOutcomeDay] = useState(today);
  const [unknownOutcome, setUnknownOutcome] = useState(false);
  const expected = cycleSchedule(data, { ...onboarding, trackingPauses: onboarding.trackingPauses?.filter(p => p.from < day) }, today).events.filter(e => e.kind === "menstrual" && !e.recorded && e.day <= day).at(-1)?.day;
  const verse = verses[Math.abs(daysBetween("2000-01-01", day)) % verses.length];
  const valid = (value: string, future = false) => {
    if (!value) return true;
    try { parseDate(value); return future || value <= today; } catch { return false; }
  };
  const run = async (change: (settings: CycleOnboarding, effective: CycleOnboarding) => Partial<CycleOnboarding>, next?: Stage | (() => Stage | undefined)) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await changeTrackingSettings((settings, current) => change(settings, effectiveTrackingSettings(current, settings, today))); const destination = typeof next === "function" ? next() : next; if (destination) setStage(destination); else onClose(); }
    catch { setError("Could not save your tracking choice. Please try again."); } finally { setBusy(false); }
  };
  const reportPatch = (s: CycleOnboarding, reason: PregnancyReport["reason"], decision: PregnancyReport["decision"], withTest = false) => {
    const previous = s.pregnancyReports?.[day];
    const legacy = (s.pregnancyTests ?? []).filter(t => t.day === day);
    const tests = [...(previous?.tests ?? legacy)];
    if (withTest) {
      const entry = { day: testDay, result };
      if (testIndex !== undefined && tests[testIndex]) tests[testIndex] = entry;
      else tests.push(entry);
    }
    return { pregnancyReports: { ...s.pregnancyReports, [day]: { reason, decision, ...(tests.length ? { tests } : {}) } },
      ...(legacy.length ? { pregnancyTests: s.pregnancyTests!.filter(t => t.day !== day) } : {}) };
  };
  const startPause = (status: "pending" | "pregnant", withTest: boolean, decision: PregnancyReport["decision"] = "pause") => {
    if (day > today || withTest && (!testDay || !valid(testDay))) { setError("Enter a valid date on or before today."); return; }
    if (existing && existing.status !== "pending" && status !== existing.status && !reportMode) {
      setError("Use the pregnancy outcome options to change active pregnancy tracking."); return;
    }
    let transitioned = false;
    void run((s, effectiveSettings) => {
      transitioned = false;
      const old = active(effectiveSettings);
      const patch = reportPatch(s, withTest ? "test" : "late", decision, withTest);
      // A report dated before the current interval is historical evidence only.
      // Never move a later independent pregnancy decision or write an inverted interval.
      if (old && day < old.from) return patch;
      if (old && old.status !== "pending" && ((old.confirmedOn ?? old.from) !== day || old.status === "postpartum")) return patch;
      // Reopening or correcting the same report must not create a future
      // interval. A historical report inside a completed interval changes
      // the dated record only, not today's pregnancy state.
      const closed = (effectiveSettings.trackingPauses ?? []).filter(p => p.through);
      const overlapping = closed.find(p => p.from <= day && p.through! >= day);
      if (!old && day < today && (overlapping || closed.some(p => p.from > day))) return patch;
      const from = old?.from ?? day;
      const retained = closed.flatMap(p => p.through! < from ? [p] : p.from < from ? [{ ...p, through: addDays(from, -1) }] : []);
      const pause: TrackingPause = { ...old, from, status, confirmedOn: status === "pregnant" ? day : undefined, frozenThrough: undefined, frozenSettings: undefined };
      transitioned = status === "pregnant" && old?.status !== "pregnant";
      return { ...patch, trackingPauses: [...retained, pause], pregnant: status === "pregnant",
        ...(s.pregnancyIntent === "pregnant" && status !== "pregnant" ? { pregnancyIntent: "unsure" } : {}) };
    }, () => transitioned ? "celebrate" : undefined);
  };
  const resume = (withTest: boolean, reason: PregnancyReport["reason"] = withTest ? "test" : "notPregnant") => {
    if (day > today || withTest && (!testDay || !valid(testDay))) { setError("Enter a valid test date."); return; }
    if (existing && existing.status !== "pending" && !reportMode) { setError("Use the pregnancy outcome options to end pregnancy tracking."); return; }
    void run((s, effectiveSettings) => {
      const old = active(effectiveSettings);
      const patch = reportPatch(s, reason, "keep", withTest);
      const raw = active(s);
      if (!old && raw?.status === "pending" && raw.from === day) {
        return { ...patch, trackingPauses: (s.trackingPauses ?? []).filter(p => p !== raw) };
      }
      if (!old && s.trackingPauses?.some(p => p.from === day && p.status === "resolved")) return { ...patch, trackingPauses: s.trackingPauses.filter(p => p.from !== day || p.status !== "resolved") };
      if (!old || day < old.from || (old.status !== "pending" && !(reportMode && old.status === "pregnant" && (old.confirmedOn ?? old.from) === day))) return patch;
      // A same-day correction removes the interval; otherwise preserve the
      // blackout until the day before the user explicitly resumes.
      const closed = (effectiveSettings.trackingPauses ?? []).filter(p => p.through);
      return { ...patch, pregnant: false, ...(s.pregnancyIntent === "pregnant" ? { pregnancyIntent: "unsure" as const } : {}), trackingPauses: day > old.from
        ? [...closed, { ...old, status: "resolved" as const, through: addDays(day, -1), confirmedOn: undefined, frozenThrough: undefined, frozenSettings: undefined }]
        : closed };
    });
  };
  const removeReport = () => void run(s => {
    const reports = { ...s.pregnancyReports }; delete reports[day];
    const pauses = (s.trackingPauses ?? []).flatMap(p => {
      if (p.status === "resolved" && p.from === day) return [];
      if (p.status === "pregnant" && reportMode && savedReport?.decision === "pregnant" && (p.confirmedOn ?? p.from) === day) {
        if (p.from === day) return [];
        return [{ ...p, status: "pending" as const, confirmedOn: undefined, conception: undefined, dueDate: undefined, lastPeriod: undefined }];
      }
      if (p.status === "pending" && p.from === day) {
        const remaining = Object.entries(reports).filter(([date, r]) => date > day && r.decision !== "keep").map(([date]) => date).sort();
        return remaining.length ? [{ ...p, from: remaining[0] }] : [];
      }
      return [p];
    });
    const corrected = active(s)?.status === "pregnant" && !pauses.some(p => p.status === "pregnant" && !p.through);
    return { pregnancyReports: reports, pregnancyTests: (s.pregnancyTests ?? []).filter(t => t.day !== day), trackingPauses: pauses,
      ...(corrected ? { pregnant: false, pregnancyIntent: "unsure" as const } : {}) };
  });
  const saveDetails = () => {
    if (![conception, lastPeriod].every(v => valid(v)) || !valid(dueDate, true) || (dueDate && conception && dueDate < conception) || (conception && lastPeriod && conception < lastPeriod) || (dueDate && lastPeriod && dueDate < lastPeriod)) {
      setError("Please check the dates. Leave any unknown date blank."); return;
    }
    void run((_s, current) => {
      const old = active(current) ?? { from: today, status: legacyPostpartum ? "postpartum" as const : "pregnant" as const };
      return { trackingPauses: replaceActive(current, { ...old, conception: conception || undefined, dueDate: dueDate || undefined, lastPeriod: lastPeriod || undefined }),
        pregnant: old.status === "pregnant" };
    });
  };
  const finish = (estimate: boolean) => {
    if (!unknownOutcome && (!outcomeDay || !valid(outcomeDay) || (existing && outcomeDay < existing.from))) { setError("Choose a date during this pregnancy, on or before today."); return; }
    void run((s, current) => {
      const old = active(current) ?? { from: legacyPregnant && outcomeDay && outcomeDay < today ? outcomeDay : today, status: "pregnant" as const };
      const date = unknownOutcome ? today : outcomeDay;
      const pause: TrackingPause = { ...old, status: outcome, confirmedOn: old.confirmedOn && old.confirmedOn <= date ? old.confirmedOn : undefined, outcomeDateKnown: !unknownOutcome,
        ...(outcome === "ended" ? { through: date, returnEstimate: estimate && !unknownOutcome, waitForAnchor: true } : { through: undefined, birthDate: unknownOutcome ? undefined : date, waitForAnchor: true }) };
      return { trackingPauses: replaceActive(current, pause), pregnant: false, postpartum: outcome === "postpartum",
        pregnancyIntent: s.pregnancyIntent === "pregnant" ? "unsure" : s.pregnancyIntent };
    });
  };
  const dateInput = (label: string, value: string, setter: (v: string) => void) => <View style={g.stack}>
    <Text style={g.label}>{label}</Text>
    <ThemedInput style={g.input} accessibilityLabel={label} placeholder="YYYY-MM-DD" value={value} onChangeText={setter} autoCapitalize="none" maxLength={10} editable={!busy} />
  </View>;
  const button = (label: string, action: () => void, primary = false) => <ActionButton style={{ flexGrow: 1, maxWidth: "100%" }} disabled={busy} variant={primary ? "primary" : "outline"} onPress={() => { setError(""); action(); }}>{label}</ActionButton>;
  const goBack = () => { setError(""); setStage(stage === "outcome" ? "details" : stage === "positive" || stage === "negative" ? "test" : "home"); };
  const canBack = !["home", "details", "celebrate"].includes(stage);
  const historyDepth = stage === "positive" || stage === "negative" ? 3 : canBack ? 2 : 1;
  const chooseTest = (index?: number) => { setTestIndex(index); setTestDay(index === undefined ? day : savedTests[index].day); if (index !== undefined) setResult(savedTests[index].result); setStage("test"); };
  return <EditSheet onBack={canBack ? goBack : undefined} historyDepth={historyDepth} title={stage === "celebrate" ? "Congratulations" : "Pregnancy tracking"} busy={busy} onClose={stage === "celebrate" ? () => setStage("details") : onClose}>
    <View style={g.stack}>
      {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
      {stage === "home" && <>
        {existing?.status === "pending" && <Text style={g.body}>Predictions are paused from your reported date. Return here when you know more.</Text>}
        <View style={g.tagRow}>
          {button("Pregnancy test taken", () => chooseTest(savedTests.length ? savedTests.length - 1 : undefined))}
          {button("I'm late", () => setStage("late"))}
          {button("I'm not pregnant · Keep tracking", () => resume(false))}
        </View>
        {savedTests.length > 0 && <View style={g.tagRow}>{savedTests.map((t,i) => <ActionButton key={i} disabled={busy} onPress={() => chooseTest(i)}>{dateLabel(t.day)} · {t.result}</ActionButton>)}{button("Add another test", () => chooseTest())}</View>}
        {savedReport && button("Remove this report", removeReport)}
      </>}
      {stage === "late" && <>
        <Text style={g.body}>{expected ? `Your estimated period was ${dateLabel(expected)} (${daysBetween(expected, day)} days ago).` : "There is no estimated period date to compare with yet."}</Text>
        <Text style={g.caption}>A late period alone does not establish pregnancy. You can keep logging or pause estimates while you find out.</Text>
        <View style={g.tagRow}>
          {button("Pause predictions for now", () => startPause("pending", false))}
          {button("Keep tracking", () => resume(false, "late"))}
        </View>
      </>}
      {stage === "test" && <>
        {dateInput("Test date", testDay, setTestDay)}
        <View style={g.tagRow}>
          {button("Positive", () => { setResult("positive"); setStage("positive"); })}
          {button("Negative", () => { setResult("negative"); setStage("negative"); })}
          {button("Unclear / invalid", () => { setResult("unclear"); setStage("negative"); })}
        </View>
      </>}
      {stage === "positive" && <>
        <Text style={g.body}>Have you taken multiple tests or confirmed with a healthcare provider? You can choose pregnancy tracking when you feel ready; more than one test is not required.</Text>
        <View style={g.tagRow}>
          {button("Yes, I'm pregnant", () => startPause("pregnant", true, "pregnant"), true)}
          {button("No, not yet", () => startPause("pending", true, "notYet"))}
          {button("I'm not sure", () => startPause("pending", true, "unsure"))}
        </View>
        <Text style={g.caption}>If you&apos;re unsure, we&apos;ll pause predictions from your reported date. Return when you know more.</Text>
      </>}
      {stage === "negative" && <>
        <Text style={g.body}>{result === "negative" ? "A negative test can be too early. If your period is still late, consider another test in a few days or ask a healthcare provider." : "An unclear result does not confirm or rule out pregnancy."}</Text>
        <View style={g.tagRow}>
          {button("Still unsure · pause predictions", () => startPause("pending", true, "unsure"))}
          {button("Save result · Keep tracking", () => resume(true))}
        </View>
      </>}
      {stage === "celebrate" && <>
        <Text style={[g.heading, { textAlign: "center" }]}>♡</Text>
        <Text style={g.body}>Wishing you peace and joy on this journey. We&apos;ll pause ordinary cycle predictions for now.</Text>
        <View style={g.card}><Text style={g.body}>{verse.text}</Text><Text style={g.scriptureReference}>{verse.reference} · KJV</Text></View>
        {button("Continue", () => setStage("details"), true)}
      </>}
      {stage === "details" && <>
        <Text style={g.body}>{(existing?.status === "postpartum" || legacyPostpartum) ? "Postpartum tracking · predictions paused" : "Pregnancy tracking is active. We'll hold off on ordinary cycle predictions."}</Text>
        {dateInput("Conception date (optional)", conception, setConception)}
        {dateInput("Estimated delivery date from your provider (optional)", dueDate, setDueDate)}
        {dateInput("Last menstrual start (optional)", lastPeriod, setLastPeriod)}
        {existing?.birthDate && <Text style={g.caption}>Birth date · {dateLabel(existing.birthDate)}</Text>}
        {button("Save details", saveDetails, true)}
        {(existing?.status === "postpartum" || legacyPostpartum) ? button("Resume when I log my next cycle", () => void run(s => {
          const p = active(s) ?? { from: today, status: "postpartum" as const };
          return { trackingPauses: replaceActive(s, { ...p, status: "ended", through: today, returnEstimate: false }), postpartum: false, breastfeeding: false, pregnant: false };
        })) : <>
          <View style={g.tagRow}>{button("Baby was born", () => { setOutcome("postpartum"); setStage("outcome"); })}
          <ActionButton disabled={busy} leading={<SymbolView name={{ ios: "heart.slash", android: "heart_broken", web: "heart_broken" }} size={20} tintColor={theme.colors.rose} />} onPress={() => { setOutcome("ended"); setStage("outcome"); }}>Pregnancy ended</ActionButton></View>
        </>}
      </>}
      {stage === "outcome" && <>
        <Text style={g.body}>{outcome === "ended" ? "We're sorry things didn't go as hoped. You don't need to share any details. Take the time you need." : "Ordinary cycle estimates will remain paused during postpartum tracking."}</Text>
        {!unknownOutcome && dateInput(outcome === "ended" ? "Date pregnancy ended" : "Birth date", outcomeDay, setOutcomeDay)}
        {button(unknownOutcome ? "Enter a date instead" : "I'm not sure of the date", () => setUnknownOutcome(x => !x))}
        {outcome === "ended" ? <>
          <Text style={g.caption}>After pregnancy loss, a period may return in around 4–8 weeks, but timing varies. Ovulation may happen before the first period. A return estimate is not a fertility prediction.</Text>
          <View style={g.tagRow}>{button("Wait until I log my next cycle", () => finish(false), true)}
          {!unknownOutcome && button("Show a tentative return estimate", () => finish(true))}</View>
        </> : button("Save and pause predictions", () => finish(false), true)}
      </>}

    </View>
  </EditSheet>;
}
