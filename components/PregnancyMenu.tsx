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
import { cycleSchedule, forecastEnd } from "@/utils/cycleModel";
import type { CycleOnboarding, PregnancyTest, TrackingPause } from "@/utils/onboarding";
import verses from "@/data/pregnancy-verses.json";

type Stage = "home" | "late" | "test" | "positive" | "negative" | "celebrate" | "details" | "outcome";
const active = (s: CycleOnboarding) => s.trackingPauses?.find(p => !p.through);
const replaceActive = (s: CycleOnboarding, next: TrackingPause) => [...(s.trackingPauses ?? []).filter(p => !!p.through), next].sort((a,b) => a.from.localeCompare(b.from));
const dateLabel = (d: string) => parseDate(d).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

export function PregnancyIcon({ color, size = 23 }: { color: string; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24">
    <Circle cx="10" cy="3.6" r="2.3" fill={color}/>
    <Path d="M9 7 Q13 7 13.5 11 Q18.5 11.5 18 16 Q17.5 18 14 18 L14 22 L11.5 22 L11.5 17 L9.5 17 L9.5 22 L7 22 L7 14 Q5 13 6.5 10 Q7 7 9 7Z" fill={color}/>
    <Path d="M10 10.5 Q11 14 15.5 14.5" stroke="#ffffff" strokeOpacity={0.7} strokeWidth={0.9} fill="none" strokeLinecap="round"/>
  </Svg>;
}

export function PregnancyMenu({ day, onClose }: { day: string; onClose: () => void }) {
  const { data, onboarding, changeTrackingSettings } = useCycleData();
  const { styles: g, theme } = useAppTheme();
  const today = useToday(), existing = active(onboarding);
  const legacyPostpartum = !existing && !onboarding.trackingPauses?.length && (onboarding.postpartum || onboarding.breastfeeding);
  const legacyPregnant = !existing && !onboarding.trackingPauses?.length && (onboarding.pregnant || onboarding.pregnancyIntent === "pregnant");
  const [stage, setStage] = useState<Stage>((existing?.status === "pregnant" || legacyPregnant || existing?.status === "postpartum" || legacyPostpartum) ? "details" : "home");
  const [result, setResult] = useState<PregnancyTest["result"]>("positive");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [testDay, setTestDay] = useState(day);
  const [conception, setConception] = useState(existing?.conception ?? "");
  const [dueDate, setDueDate] = useState(existing?.dueDate ?? "");
  const [lastPeriod, setLastPeriod] = useState(existing?.lastPeriod ?? "");
  const [outcome, setOutcome] = useState<"ended" | "postpartum">("ended");
  const [outcomeDay, setOutcomeDay] = useState(today);
  const [unknownOutcome, setUnknownOutcome] = useState(false);
  const expected = cycleSchedule(data, onboarding, today).events.filter(e => e.kind === "menstrual" && !e.recorded && e.day <= day).at(-1)?.day;
  const verse = verses[Math.abs(daysBetween("2000-01-01", day)) % verses.length];
  const valid = (value: string, future = false) => {
    if (!value) return true;
    try { parseDate(value); return future || value <= today; } catch { return false; }
  };
  const run = async (change: (settings: CycleOnboarding) => Partial<CycleOnboarding>, next?: Stage) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await changeTrackingSettings(change); if (next) setStage(next); else onClose(); }
    catch { setError("Could not save your tracking choice. Please try again."); } finally { setBusy(false); }
  };
  const recordTest = (s: CycleOnboarding) => {
    const tests = [...(s.pregnancyTests ?? []).filter(t => t.day !== testDay || t.result !== result), { day: testDay, result }];
    if (tests.length > 100) throw new Error("Pregnancy report limit");
    return tests;
  };
  const startPause = (status: "pending" | "pregnant", withTest: boolean) => {
    if (withTest && (!testDay || !valid(testDay))) { setError("Enter a valid test date on or before today."); return; }
    void run(s => {
      const old = active(s), reported = withTest ? testDay : day;
      const lastClosed = s.trackingPauses?.filter(p => p.through).at(-1)?.through;
      const from = old?.from ?? (lastClosed && reported <= lastClosed ? addDays(lastClosed, 1) : reported);
      if (from > today || old?.status === "pregnant" || old?.status === "postpartum") throw new Error("Resolve current tracking first");
      const pause: TrackingPause = { ...old, from, status,
        ...(status === "pending" ? { frozenThrough: old?.frozenThrough ?? forecastEnd(today),
          frozenSettings: old?.frozenSettings ?? { cycleLength: s.cycleLength, periodLength: s.periodLength, ovulationDay: s.ovulationDay } }
          : { frozenThrough: undefined, frozenSettings: undefined }) };
      return { trackingPauses: replaceActive(s, pause), ...(withTest ? { pregnancyTests: recordTest(s) } : {}),
        pregnant: status === "pregnant", ...(s.pregnancyIntent === "pregnant" && status !== "pregnant" ? { pregnancyIntent: "unsure" } : {}) };
    }, status === "pregnant" ? "celebrate" : undefined);
  };
  const resume = (withTest: boolean) => {
    if (withTest && (!testDay || !valid(testDay))) { setError("Enter a valid test date."); return; }
    void run(s => {
      const old = active(s);
      if (old && old.status !== "pending") throw new Error("Resolve pregnancy in settings");
      return { ...(old ? { trackingPauses: replaceActive(s, { ...old, status: "resolved", through: today }) } : {}),
        ...(withTest ? { pregnancyTests: recordTest(s) } : {}) };
    });
  };
  const saveDetails = () => {
    if (![conception, lastPeriod].every(v => valid(v)) || !valid(dueDate, true) || (dueDate && conception && dueDate < conception) || (conception && lastPeriod && conception < lastPeriod) || (dueDate && lastPeriod && dueDate < lastPeriod)) {
      setError("Please check the dates. Leave any unknown date blank."); return;
    }
    void run(s => {
      const old = active(s) ?? { from: today, status: legacyPostpartum ? "postpartum" as const : "pregnant" as const };
      return { trackingPauses: replaceActive(s, { ...old, conception: conception || undefined, dueDate: dueDate || undefined, lastPeriod: lastPeriod || undefined }),
        pregnant: old.status === "pregnant" };
    });
  };
  const finish = (estimate: boolean) => {
    if (!unknownOutcome && (!outcomeDay || !valid(outcomeDay) || (existing && outcomeDay < existing.from))) { setError("Choose a date during this pregnancy, on or before today."); return; }
    void run(s => {
      const old = active(s) ?? { from: legacyPregnant && outcomeDay && outcomeDay < today ? outcomeDay : today, status: "pregnant" as const };
      const date = unknownOutcome ? today : outcomeDay;
      const pause: TrackingPause = { ...old, status: outcome, outcomeDateKnown: !unknownOutcome,
        ...(outcome === "ended" ? { through: date, returnEstimate: estimate && !unknownOutcome, waitForAnchor: true } : { through: undefined, birthDate: unknownOutcome ? undefined : date, waitForAnchor: true }) };
      return { trackingPauses: replaceActive(s, pause), pregnant: false, postpartum: outcome === "postpartum",
        pregnancyIntent: s.pregnancyIntent === "pregnant" ? "unsure" : s.pregnancyIntent };
    });
  };
  const dateInput = (label: string, value: string, setter: (v: string) => void) => <View style={g.stack}>
    <Text style={g.label}>{label}</Text>
    <ThemedInput style={g.input} accessibilityLabel={label} placeholder="YYYY-MM-DD" value={value} onChangeText={setter} autoCapitalize="none" maxLength={10} editable={!busy} />
  </View>;
  const button = (label: string, action: () => void, primary = false) => <ActionButton disabled={busy} variant={primary ? "primary" : "outline"} onPress={() => { setError(""); action(); }}>{label}</ActionButton>;
  return <EditSheet title={stage === "celebrate" ? "Congratulations" : "Pregnancy tracking"} busy={busy} onClose={stage === "celebrate" ? () => setStage("details") : onClose}>
    <View style={g.stack}>
      {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
      {stage === "home" && <>
        {existing?.status === "pending" && <Text style={g.body}>Predictions are paused. Your existing estimates are kept. Return here when you know more.</Text>}
        {button("Pregnancy test taken", () => setStage("test"))}
        {button("I'm late", () => setStage("late"))}
        {existing?.status === "pending" && button("I'm not pregnant · resume tracking", () => resume(false))}
        {(onboarding.pregnancyTests ?? []).slice(-3).map((t,i) => <Text key={t.day + t.result + i} style={g.caption}>{dateLabel(t.day)} · Test: {t.result}</Text>)}
      </>}
      {stage === "late" && <>
        <Text style={g.body}>{expected ? `Your estimated period was ${dateLabel(expected)} (${daysBetween(expected, day)} days ago).` : "There is no estimated period date to compare with yet."}</Text>
        <Text style={g.caption}>A late period alone does not establish pregnancy. You can keep logging or pause estimates while you find out.</Text>
        {button("Pregnancy test taken", () => setStage("test"))}
        {button("Pause predictions for now", () => startPause("pending", false))}
        {button("Keep tracking", onClose)}
      </>}
      {stage === "test" && <>
        {dateInput("Test date", testDay, setTestDay)}
        {button("Positive", () => { setResult("positive"); setStage("positive"); })}
        {button("Negative", () => { setResult("negative"); setStage("negative"); })}
        {button("Unclear / invalid", () => { setResult("unclear"); setStage("negative"); })}
      </>}
      {stage === "positive" && <>
        <Text style={g.body}>Have you taken multiple tests or confirmed with a healthcare provider? You can choose pregnancy tracking when you feel ready; more than one test is not required.</Text>
        {button("Yes, I'm pregnant", () => startPause("pregnant", true), true)}
        {button("No, not yet", () => startPause("pending", true))}
        {button("I'm not sure", () => startPause("pending", true))}
        <Text style={g.caption}>If you&apos;re unsure, we&apos;ll pause predictions and keep existing estimates. Return when you know more and record the date you learned the result.</Text>
      </>}
      {stage === "negative" && <>
        <Text style={g.body}>{result === "negative" ? "A negative test can be too early. If your period is still late, consider another test in a few days or ask a healthcare provider." : "An unclear result does not confirm or rule out pregnancy."}</Text>
        {button("Still unsure · pause predictions", () => startPause("pending", true))}
        {button("Save result · continue ordinary tracking", () => resume(true))}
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
          {button("Baby was born", () => { setOutcome("postpartum"); setStage("outcome"); })}
          <ActionButton disabled={busy} leading={<SymbolView name={{ ios: "heart.slash", android: "heart_broken", web: "heart_broken" }} size={20} tintColor={theme.colors.rose} />} onPress={() => { setOutcome("ended"); setStage("outcome"); }}>Pregnancy ended</ActionButton>
        </>}
      </>}
      {stage === "outcome" && <>
        <Text style={g.body}>{outcome === "ended" ? "We're sorry things didn't go as hoped. You don't need to share any details. Take the time you need." : "Ordinary cycle estimates will remain paused during postpartum tracking."}</Text>
        {!unknownOutcome && dateInput(outcome === "ended" ? "Date pregnancy ended" : "Birth date", outcomeDay, setOutcomeDay)}
        {button(unknownOutcome ? "Enter a date instead" : "I'm not sure of the date", () => setUnknownOutcome(x => !x))}
        {outcome === "ended" ? <>
          <Text style={g.caption}>After pregnancy loss, a period may return in around 4–8 weeks, but timing varies. Ovulation may happen before the first period. A return estimate is not a fertility prediction.</Text>
          {button("Wait until I log my next cycle", () => finish(false), true)}
          {!unknownOutcome && button("Show a tentative return estimate", () => finish(true))}
        </> : button("Save and pause predictions", () => finish(false), true)}
      </>}
      {stage !== "home" && stage !== "celebrate" && stage !== "details" && button("Back", () => setStage(stage === "outcome" ? "details" : "home"))}
    </View>
  </EditSheet>;
}
