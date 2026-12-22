import { DatePickerDialog } from "./DatePickerDialog";
import { FieldButton } from "./FieldBox";
import { wheelDateText } from "@/utils/dateWheel";
import { HistoryModal } from "./HistoryModal";
import { userError } from "@/src/services/diagnostics";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";
import { usePanelNavigationGuard } from "./PanelNavigationGuard";
import { cycleContext } from "@/utils/cycleModel";
import { addDays, parseDate } from "@/utils/cycle";
import { recordedDates } from "@/utils/cycleSettings";
import { ActionButton } from "./ActionButton";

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
  const monthKeys = [...new Set(dates.map((day) => day.slice(0, 7)))];
  const [months, setMonths] = useState<string[]>([]);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const selectedMonths = months.filter((month) => monthKeys.includes(month));
  const [pending, setPending] = useState<{ scope: Scope; fingerprint: string; range: Parameters<typeof resetCycleData>[0] }>();
  const [busy, setBusy] = useState(false);
  const clearing = useRef(false);
  const [message, setMessage] = useState("");
  const [checking, setChecking] = useState(true);
  const navigationGuard = usePanelNavigationGuard();
  useEffect(() => {
    if (!pending && !monthPickerOpen) return;
    return navigationGuard(() => {});
  }, [pending, monthPickerOpen, navigationGuard]);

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
      {monthKeys.length > 0 ? <>
        <FieldButton style={[g.fieldAction, { backgroundColor: theme.colors.surface }, unavailable && g.disabled]}
          accessibilityRole="button" accessibilityLabel="Choose months"
          accessibilityState={{ expanded: monthPickerOpen, disabled: unavailable }}
          disabled={unavailable} onPress={() => { if (canChoose()) setMonthPickerOpen(true); }}>
          <Text style={g.label}>{selectedMonths.length ? `${selectedMonths.length} ${selectedMonths.length === 1 ? "month" : "months"} selected · Edit` : "Choose months"}</Text>
        </FieldButton>
        {selectedMonths.length > 0 && <Text style={g.caption}>
          {selectedMonths.map(month => wheelDateText(month, true)).join(", ")}
        </Text>}
      </> : <Text style={g.caption}>No tracked months to show.</Text>}
      {monthPickerOpen && monthKeys.length > 0 && <DatePickerDialog title="Choose months" monthOnly allowedMonths={monthKeys}
        minDate={monthKeys[0] + "-01"} maxDate={dates.at(-1)}
        value={selectedMonths.at(-1) ? selectedMonths.at(-1) + "-01" : undefined}
        selection={selectedMonths} onCancel={() => setMonthPickerOpen(false)} onConfirmMonths={next => {
          setMonthPickerOpen(false);
          if (canChoose()) { setMessage(""); setMonths(next.filter(month => monthKeys.includes(month))); }
        }} />}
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
