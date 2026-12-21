import { HistoryModal } from "./HistoryModal";
import { userError } from "@/src/services/diagnostics";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";
import { usePanelNavigationGuard } from "./PanelNavigationGuard";
import { cycleContext } from "@/utils/cycleModel";
import { addDays, dateKey, parseDate } from "@/utils/cycle";
import { recordedDates } from "@/utils/cycleSettings";
import { ActionButton } from "./ActionButton";

const weekdays = ["S", "M", "T", "W", "T", "F", "S"];
const row = { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 } as const;
type Scope = "current" | "month" | "all";

export function ClearCycleData() {
  const { data, onboarding, resetCycleData, syncNow, ready } = useCycleData();
  const { styles: g, theme } = useAppTheme();
  const today = useToday();
  const dates = recordedDates(data, onboarding);
  const current = cycleContext(data, onboarding, today).start ??
    dates.find((day) => day <= today && day >= addDays(today, -onboarding.cycleLength * 2));
  const hasCurrent = !!current && dates.some((day) => day >= current && day <= today);
  const tracked = new Set(dates);
  const monthKeys = [...new Set(dates.map((day) => day.slice(0, 7)))];
  const [months, setMonths] = useState<string[]>([]);
  const selectedMonths = months.filter((month) => monthKeys.includes(month));
  const [pending, setPending] = useState<{ scope: Scope; fingerprint: string; range: Parameters<typeof resetCycleData>[0] }>();
  const [busy, setBusy] = useState(false);
  const clearing = useRef(false);
  const [message, setMessage] = useState("");
  const [checking, setChecking] = useState(true);
  const navigationGuard = usePanelNavigationGuard();
  useEffect(() => {
    if (!pending) return;
    return navigationGuard(() => {});
  }, [pending, navigationGuard]);

  useEffect(() => {
    let active = true;
    void syncNow().then((result) => {
      if (result.outcome === "failed") throw new Error("Cloud check unavailable");
    }).catch(() => {
      if (active) setMessage("Could not retrieve your latest records. Please try again before clearing data.");
    }).finally(() => {
      if (active) setChecking(false);
    });
    return () => { active = false; };
  }, [syncNow]);

  const unavailable = checking || !ready || busy;
  const canChoose = () => {
    if (pending) return false;
    return !unavailable;
  };
  const request = (scope: Scope, range: Parameters<typeof resetCycleData>[0]) => {
    if (!canChoose()) return;
    setMessage("");
    if (scope !== "month") setMonths([]);
    setPending({ scope, fingerprint: JSON.stringify([data, onboarding]), range });
  };
  const chooseMonth = (month: string) => {
    if (!canChoose()) return;
    setMessage("");
    setMonths((previous) => previous.includes(month)
      ? previous.filter((value) => value !== month)
      : [...previous, month].sort());
  };
  const dismiss = () => {
    setPending(undefined);
  };
  const clear = async (mode: "cycle" | "all") => {
    if (!pending || clearing.current) return;
    const rangeChanged = pending.range.scope === "from" &&
      (pending.range.from !== current || pending.range.through !== today);
    if (rangeChanged || pending.fingerprint !== JSON.stringify([data, onboarding])) {
      dismiss();
      setMessage("Your saved records changed. Check your selection and tap Clear again.");
      return;
    }
    clearing.current = true;
    setBusy(true);
    setMessage("");
    try {
      await resetCycleData({ ...pending.range, mode });
      setMonths([]);
      dismiss();
      setMessage(mode === "cycle" ? "Cycle data cleared. Journal entries were kept." : "All data in the selected dates was cleared.");
    } catch (error) {
      dismiss();
      setMessage(userError(error, "Could not clear the selected data. Please try again."));
    } finally {
      clearing.current = false;
      setBusy(false);
    }
  };
  const action = (label: string, onPress: () => void, enabled: boolean) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={unavailable || (!enabled && !pending)}
      onPress={onPress} style={{ minHeight: 44, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 5, opacity: enabled ? 1 : 0.5 }}>
      <Text style={[g.label, { color: theme.colors.rose }]}>Clear</Text>
      <SymbolView name={{ ios: "trash", android: "delete", web: "delete" }} size={16} tintColor={theme.colors.rose} />
    </Pressable>
  );
  const dateLabel = (day: string) => parseDate(day).toLocaleDateString(undefined, {
    month: "short", day: "numeric", ...(current?.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
  });

  return (
    <View style={g.stack}>
      <View style={g.sectionRule}>
        <View style={g.rule} />
        <Text style={g.heading}>Clear cycle data</Text>
        <View style={g.rule} />
      </View>
      {checking && <Text style={g.caption}>Checking saved cycle data…</Text>}
      <View style={row}>
        <View style={{ flex: 1 }}>
          <Text style={g.body}>Clear current cycle</Text>
          <Text style={[g.body, { fontStyle: "italic" }]}>{hasCurrent && current ? `${dateLabel(current)} – ${dateLabel(today)}` : "No current cycle data."}</Text>
        </View>
        {action("Clear current cycle", () => {
          if (current) request("current", { scope: "from", from: current, through: today });
          else canChoose();
        }, hasCurrent)}
      </View>
      <View style={{ height: 1, backgroundColor: theme.colors.border }} />
      <View style={row}>
        <View style={{ flex: 1 }}>
          <Text style={g.body}>Clear by month</Text>
          <Text style={g.caption}>Browse months with saved cycles</Text>
        </View>
        {!!selectedMonths.length && action("Clear selected months", () => request("month", { scope: "months", months: selectedMonths }), true)}
      </View>
      {selectedMonths.length === 1 && (
        <View style={g.tagRow}>
          <ActionButton disabled={unavailable} onPress={() => {
            if (canChoose()) setMonths(monthKeys.filter((month) => month >= selectedMonths[0] && month <= today.slice(0, 7)));
          }}>Selected month through now</ActionButton>
          <ActionButton disabled={unavailable} onPress={() => {
            if (canChoose()) setMonths(monthKeys.filter((month) => month <= selectedMonths[0]));
          }}>Selected month and earlier</ActionButton>
        </View>
      )}
      <View style={[g.card, { padding: 14, height: 234 }]}>
        {!monthKeys.length ? (
          <Text style={g.caption}>No tracked months to show.</Text>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ gap: 10, paddingVertical: 2 }}>
            {monthKeys.map((key) => {
              const included = selectedMonths.includes(key);
              const first = new Date(
                  Number(key.slice(0, 4)),
                  Number(key.slice(5, 7)) - 1,
                  1,
                ),
                name = first.toLocaleDateString("en-US", {
                  month: "long",
                  year: "numeric",
                }),
                offset = first.getDay(),
                daysInMonth = new Date(
                  first.getFullYear(),
                  first.getMonth() + 1,
                  0,
                ).getDate();
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityLabel={`Select ${name}`}
                  accessibilityState={{ selected: included }}
                  disabled={busy || checking || !ready}
                  onPress={() => chooseMonth(key)}
                  style={{
                    width: 186,
                    padding: 10,
                    borderWidth: 1,
                    borderColor: included
                      ? theme.colors.primaryAction
                      : theme.colors.border,
                    borderRadius: theme.radius.sm,
                    backgroundColor: included
                      ? theme.colors.roseWash
                      : theme.colors.calendarSurface,
                    gap: 6,
                  }}
                >
                  <Text
                    style={[
                      g.label,
                      {
                        textAlign: "center",
                        color: included
                          ? theme.colors.primaryAction
                          : theme.colors.text,
                      },
                    ]}
                  >
                    {name}
                  </Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                    {weekdays.map((d, i) => (
                      <Text
                        key={i}
                        style={{
                          width: "14.28%",
                          textAlign: "center",
                          fontSize: 9,
                          color: theme.colors.muted,
                        }}
                      >
                        {d}
                      </Text>
                    ))}
                    {Array.from({ length: offset + daysInMonth }, (_, i) => {
                      const day = i - offset + 1;
                      if (day < 1)
                        return (
                          <View
                            key={`e${i}`}
                            style={{ width: "14.28%", height: 19 }}
                          />
                        );
                      const keyDate = dateKey(
                        new Date(first.getFullYear(), first.getMonth(), day),
                      );
                      const saved = tracked.has(keyDate);
                      return (
                        <View
                          key={keyDate}
                          style={{
                            width: "14.28%",
                            height: 19,
                            alignItems: "center",
                            justifyContent: "center",
                            backgroundColor: included
                              ? theme.colors.roseSoft
                              : "transparent",
                            borderRadius: 3,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 10,
                              color: saved
                                ? theme.colors.primaryActionText
                                : theme.colors.text,
                              backgroundColor: saved
                                ? theme.colors.primaryAction
                                : "transparent",
                              overflow: "hidden",
                              borderRadius: theme.radius.pill,
                              minWidth: 16,
                              textAlign: "center",
                            }}
                          >
                            {day}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                  <Text style={[g.caption, { textAlign: "center" }]}>
                    {dates.filter((d) => d.startsWith(key)).length} tracked days
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>
      <View style={{ height: 1, backgroundColor: theme.colors.border }} />
      <View style={row}>
        <SymbolView name={{ ios: "exclamationmark.triangle", android: "warning", web: "warning" }} size={18} tintColor={theme.colors.danger} />
        <Text style={[g.body, { flex: 1 }]}>Clear all cycle data</Text>
        {action("Clear all cycle data", () => request("all", { scope: "all" }), !!dates.length)}
      </View>
      {!!message && <Text accessibilityLiveRegion="polite" style={g.body}>{message}</Text>}
      {pending && (
        <HistoryModal transparent visible animationType="fade" onRequestClose={() => { if (!busy) dismiss(); }}>
          <View style={{ flex: 1, justifyContent: "center", padding: theme.spacing.md, backgroundColor: theme.colors.overlay }}>
            <View accessibilityViewIsModal style={[g.card, { width: "100%", maxWidth: 500, alignSelf: "center", gap: theme.spacing.md }]}>
              <Text accessibilityRole="header" style={g.heading}>What would you like to clear?</Text>
              <Text style={g.body}>
                {pending.range.scope === "from" ? `${dateLabel(pending.range.from)} – ${dateLabel(pending.range.through)}`
                  : pending.range.scope === "months" ? `${pending.range.months.length} selected ${pending.range.months.length === 1 ? "month" : "months"}` : "All tracked dates"}
              </Text>
              <View style={[g.row, { alignItems: "stretch" }]}>
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => void clear("cycle")}
                  style={[g.card, { flex: 1, minHeight: 132, padding: theme.spacing.sm, justifyContent: "center", gap: theme.spacing.xs, backgroundColor: theme.colors.roseWash }]}>
                  <Text style={g.label}>Clear only cycle data</Text>
                  <Text style={g.caption}>Keep journal entries, notes, and reflections</Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => void clear("all")}
                  style={[g.card, { flex: 1, minHeight: 132, padding: theme.spacing.sm, justifyContent: "center", gap: theme.spacing.xs, borderColor: theme.colors.danger }]}>
                  <Text style={[g.label, { color: theme.colors.danger }]}>Clear all data</Text>
                  <Text style={g.caption}>{pending.range.scope === "all"
                    ? "Includes journal entries, notes, reflections, and cycle settings"
                    : "Includes journal entries, notes, and reflections"}</Text>
                </Pressable>
              </View>
              {busy && <Text accessibilityLiveRegion="polite" style={g.body}>Clearing…</Text>}
              <ActionButton disabled={busy} onPress={dismiss}>Cancel</ActionButton>
            </View>
          </View>
        </HistoryModal>
      )}
    </View>
  );
}
