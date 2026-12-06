import { userError } from "@/src/services/diagnostics";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";
import { cycleContext } from "@/utils/cycleModel";
import { addDays, dateKey } from "@/utils/cycle";
import { clearRangeSummary } from "@/utils/clearCycleData";
import { recordedDates } from "@/utils/cycleSettings";
import { ActionButton } from "./ActionButton";
const weekdays = ["S", "M", "T", "W", "T", "F", "S"];
export function ClearCycleData() {
  const { data, onboarding, resetCycleData, syncNow, ready } = useCycleData();
  const { styles: g, theme } = useAppTheme();
  const today = useToday();
  const context = cycleContext(data, onboarding, today),
    dates = recordedDates(data);
  const recent = dates.filter(
    (d) => d <= today && d >= addDays(today, -onboarding.cycleLength * 2),
  );
  const current = context.start ?? recent[0];
  const tracked = new Set(dates);
  const monthKeys = Array.from(
    new Set(dates.map((day) => day.slice(0, 7))),
  ).sort();
  const [scope, setScope] = useState<"current" | "month" | "all" | null>(null),
    [month, setMonth] = useState(""),
    [rangeMode, setRangeMode] = useState<"only" | "earlier" | "through" | null>(
      null,
    );
  const [review, setReview] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [checking, setChecking] = useState(true);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      try {
        const result = await syncNow();
        if (result.outcome === "failed")
          throw new Error("Cloud check unavailable");
      } catch {
        if (active)
          setMessage(
            "Could not retrieve your latest records. Please try again before clearing data.",
          );
      } finally {
        if (active) setChecking(false);
      }
    });
    return () => {
      active = false;
    };
  }, [syncNow]);
  const monthStart = month ? `${month}-01` : null;
  const monthEnd = month
    ? dateKey(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
    : null;
  const from =
    scope === "all"
      ? null
      : scope === "current"
        ? current
        : scope === "month" && rangeMode === "earlier"
          ? dates[0]
          : scope === "month"
            ? monthStart
            : null;
  const through =
    scope === "all"
      ? today
      : scope === "current" || (scope === "month" && rangeMode === "through")
        ? today
        : monthEnd;
  const valid =
    !!scope &&
    (scope === "all" || !!from) &&
    (scope !== "month" || !!rangeMode);
  const count = valid
    ? clearRangeSummary(data, from ?? null, through ?? today)
    : null;
  const fingerprint = JSON.stringify({ scope, from, through, data });
  const confirming = review === fingerprint;
  const selectedMonthName = month
    ? new Date(`${month}-01T12:00:00`).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      })
    : "";
  const displayDate = (value: string) =>
    new Date(`${value}T12:00:00`).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  const chooseCurrent = () => {
    setScope("current");
    setRangeMode(null);
    setReview(null);
    setMessage("");
  };
  const chooseMonth = (value: string) => {
    setMonth(value);
    setScope("month");
    setRangeMode(null);
    setReview(null);
    setMessage("");
  };
  const clear = async () => {
    if (!valid || !count?.recordedDays || busy) return;
    setBusy(true);
    setMessage("");
    try {
      await resetCycleData(from ?? null, through ?? today);
      setScope(null);
      setMonth("");
      setRangeMode(null);
      setReview(null);
      setMessage("Selected cycle data cleared.");
    } catch (error) {
      setMessage(
        userError(
          error,
          "Could not clear the selected data. Please try again.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const reviewSelection = valid && count && (
        <View style={[g.formSection, { paddingTop: 4 }]}>
          <Text style={g.body}>
            {scope === "all"
              ? "All saved dates"
              : `${displayDate(from ?? today)} – ${displayDate(through ?? today)} · ${count.calendarDays} calendar days`}
          </Text>
          <Text style={g.caption}>
            {count.recordedDays} saved days. Includes cycle markings, check-ins,
            journal pages and reflections.
            {scope === "all"
              ? " Clearing all also resets cycle setup."
              : " Records outside this selection stay unchanged."}
          </Text>
          {!count.recordedDays ? (
            <Text style={g.caption}>No saved records in this selection.</Text>
          ) : confirming ? (
            <>
              <Text accessibilityRole="alert" style={g.body}>
                Permanently clear these records? This cannot be undone.
              </Text>
              <View style={g.tagRow}>
                <ActionButton
                  variant="danger"
                  disabled={busy}
                  onPress={() => {
                    void clear();
                  }}
                >
                  {busy ? "Clearing…" : scope === "all" ? "Clear all cycle data" : scope === "month" ? "Clear selected month data" : "Clear current cycle"}
                </ActionButton>
                <ActionButton disabled={busy} onPress={() => setReview(null)}>
                  Keep data
                </ActionButton>
              </View>
            </>
          ) : (
            <ActionButton
              disabled={busy}
              onPress={() => setReview(fingerprint)}
            >
              {scope === "all" ? "Review all cycle data" : scope === "month" ? "Review selected month data" : "Review current cycle"}
            </ActionButton>
          )}
        </View>
      );
  return (
    <View style={g.stack}>
      <View style={g.sectionRule}>
        <View style={g.rule} />
        <Text style={g.heading}>Clear cycle data</Text>
        <View style={g.rule} />
      </View>
      <Text style={[g.caption, { textAlign: "center" }]}>
        Choose the saved cycle records to remove. Nothing is deleted until you
        confirm.
      </Text>
      {checking && <Text style={g.caption}>Checking saved cycle data…</Text>}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{
          selected: scope === "current",
          disabled: !current || checking || !ready,
        }}
        disabled={!current || checking || !ready || busy}
        onPress={chooseCurrent}
        style={[g.choiceRow, scope === "current" && g.tagSelected]}
      >
        <View style={{ flex: 1 }}>
          <Text style={g.body}>Current cycle</Text>
          <Text style={g.caption}>
            {current
              ? `Clear ${displayDate(current)} through today`
              : dates.length
                ? "No records in the current cycle."
                : "Nothing logged yet."}
          </Text>
        </View>
        <Text style={g.caption}>
          {current
            ? new Date(`${today}T12:00:00`).toLocaleDateString("en-US", {
                month: "long",
                year: "numeric",
              })
            : dates.length
              ? "No current records"
              : "Nothing logged yet"}
        </Text>
      </Pressable>
      {scope === "current" && reviewSelection}
      <View style={[g.card, { padding: 14, gap: 12 }]}>
        <View>
          <Text style={g.body}>Clear by month</Text>
          <Text style={g.caption}>Browse months with saved cycle marks.</Text>
        </View>
        {scope === "month" && month && (
          <View style={[g.tagRow, { justifyContent: "center" }]}>
            {(
              [
                { id: "only", label: `${selectedMonthName} only` },
                { id: "earlier", label: `${selectedMonthName} & earlier` },
                { id: "through", label: `${selectedMonthName} → today` },
              ] as const
            ).map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected: rangeMode === item.id }}
                disabled={busy || checking || !ready}
                onPress={() => {
                  setRangeMode(item.id);
                  setReview(null);
                }}
                style={[g.tag, rangeMode === item.id && g.tagSelected]}
              >
                <Text style={g.tagText}>
                  {rangeMode === item.id ? "✓ " : ""}
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
        {!monthKeys.length ? (
          <Text style={g.caption}>No tracked months to show.</Text>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator
            contentContainerStyle={{ gap: 10, paddingVertical: 2 }}
          >
            {monthKeys.map((key) => {
              const included =
                scope === "all" ||
                (valid &&
                  !!from &&
                  key >= from.slice(0, 7) &&
                  key <= (through ?? today).slice(0, 7)) ||
                (scope === "month" && month === key);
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
                      ? theme.colors.primary
                      : theme.colors.border,
                    borderRadius: 14,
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
                          ? theme.colors.primary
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
                      const saved = tracked.has(keyDate),
                        selected =
                          valid &&
                          (scope === "all" ||
                            (!!from &&
                              keyDate >= from &&
                              keyDate <= (through ?? today)));
                      return (
                        <View
                          key={keyDate}
                          style={{
                            width: "14.28%",
                            height: 19,
                            alignItems: "center",
                            justifyContent: "center",
                            backgroundColor: selected
                              ? theme.colors.roseSoft
                              : "transparent",
                            borderRadius: 3,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 10,
                              color: saved
                                ? theme.colors.onPrimary
                                : theme.colors.text,
                              backgroundColor: saved
                                ? theme.colors.primary
                                : "transparent",
                              overflow: "hidden",
                              borderRadius: 12,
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
        {scope === "month" && reviewSelection}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{
          selected: scope === "all",
          disabled: !dates.length || checking || !ready,
        }}
        disabled={!dates.length || checking || !ready || busy}
        onPress={() => {
          setScope("all");
          setRangeMode(null);
          setReview(null);
          setMonth("");
        }}
        style={[g.choiceRow, scope === "all" && g.tagSelected]}
      >
        <View style={{ flex: 1 }}>
          <Text style={g.body}>Clear all cycle data</Text>
          <Text style={g.caption}>
            {dates.length
              ? `${dates.length} saved days · includes the full saved history`
              : "No saved cycle data to clear."}
          </Text>
        </View>
        <Text style={g.caption}>{scope === "all" ? "✓" : "›"}</Text>
      </Pressable>
      {scope === "all" && reviewSelection}
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={g.body}>
          {message}
        </Text>
      )}
    </View>
  );
}
