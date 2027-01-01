import { useEffect, useImperativeHandle, useRef, useState, type ComponentRef, type Ref } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { setWheelPart, wheelDate, wheelDateText, wheelMonthText, wheelOptions, type WheelPart, type WheelRules } from "@/utils/dateWheel";
import { FieldButton, fieldWebProps } from "./FieldBox";
import { HistoryModal } from "./HistoryModal";
import { ModalCloseButton } from "./ModalCloseButton";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { useToday } from "./useToday";

const rowHeight = 42;
type WheelHandle = { currentValue: () => number };
const parts: readonly WheelPart[] = ["month", "day", "year"];
const partLabel = { month: "Month", day: "Day", year: "Year" };
const wheelWebStyle = Platform.OS === "web" ? { overscrollBehavior: "contain" } : {};
const formatPart = (part: WheelPart, value: number) => part === "month" ? wheelMonthText(value) : part === "day" ? String(value).padStart(2, "0") : String(value);

function Wheel({ part, values, value, rows, onChange, wheelRef }: {
  part: WheelPart; values: readonly number[]; value: number; rows: number;
  onChange: (value: number) => void; wheelRef: Ref<WheelHandle>;
}) {
  const { theme, styles: g } = useAppTheme();
  const index = Math.max(0, values.indexOf(value));
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const observed = useRef(index);
  const target = useRef<number | undefined>(index);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dragging = useRef(false);
  const [center, setCenter] = useState(index);
  const padding = (rows - 1) * rowHeight / 2;
  const clamp = (next: number) => Math.max(0, Math.min(values.length - 1, next));
  useImperativeHandle(wheelRef, () => ({ currentValue: () => values[observed.current] ?? value }), [values, value]);

  const move = (next: number) => {
    clearTimeout(timer.current);
    observed.current = next;
    setCenter(next);
    target.current = next;
    scroll.current?.scrollTo({ y: next * rowHeight, animated: false });
  };

  const choose = (next: number) => {
    next = clamp(next);
    move(next);
    const selected = values[next];
    if (selected !== undefined && selected !== value) onChange(selected);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  // A different column can clamp this value, for example January 31 → February 28.
  const previous = useRef(index);
  useEffect(() => {
    if (index === previous.current || index === observed.current) { previous.current = index; return; }
    previous.current = index;
    const frame = requestAnimationFrame(() => {
      scroll.current?.scrollTo({ y: index * rowHeight, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [index]);

  const onKeyDown = (event: { nativeEvent: { key: string }; preventDefault: () => void; stopPropagation: () => void }) => {
    const key = event.nativeEvent.key;
    if (!["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (key === "Home") choose(0);
    else if (key === "End") choose(values.length - 1);
    else choose(observed.current + (key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : key === "PageUp" ? -rows : rows));
  };

  return <View style={{ flex: 1, minWidth: 0 }}>
    <Text style={[g.caption, { textAlign: "center" }]}>{partLabel[part]}</Text>
    <ScrollView ref={scroll} {...fieldWebProps}
      {...(Platform.OS === "web" ? { onKeyDown, tabIndex: 0 } : {})}
      accessibilityRole="adjustable" accessibilityLabel={partLabel[part]}
      accessibilityValue={{ text: formatPart(part, values[center] ?? value) }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ nativeEvent: { actionName } }) => choose(observed.current + (actionName === "increment" ? 1 : -1))}
      style={{ height: rows * rowHeight, flexGrow: 0, ...wheelWebStyle }}
      contentContainerStyle={{ paddingVertical: padding }} contentOffset={{ x: 0, y: index * rowHeight }}
      onLayout={() => { if (target.current !== undefined) scroll.current?.scrollTo({ y: observed.current * rowHeight, animated: false }); }}
      scrollEnabled={values.length > 1} showsVerticalScrollIndicator={false} bounces={false}
      nestedScrollEnabled keyboardShouldPersistTaps="handled" snapToInterval={rowHeight} decelerationRate="fast" scrollEventThrottle={16}
      onScrollBeginDrag={() => { dragging.current = true; target.current = undefined; clearTimeout(timer.current); }}
      onScrollEndDrag={() => { dragging.current = false; timer.current = setTimeout(() => choose(observed.current), 100); }}
      onMomentumScrollBegin={() => clearTimeout(timer.current)}
      onScroll={({ nativeEvent }) => {
        const next = clamp(Math.round(nativeEvent.contentOffset.y / rowHeight));
        if (target.current === next) { target.current = undefined; return; }
        target.current = undefined;
        observed.current = next;
        setCenter(next);
        clearTimeout(timer.current);
        if (!dragging.current) timer.current = setTimeout(() => choose(next), 100);
      }}
      onMomentumScrollEnd={({ nativeEvent }) => { dragging.current = false; choose(Math.round(nativeEvent.contentOffset.y / rowHeight)); }}
    >
      {values.map((option, i) => <Pressable key={option} {...fieldWebProps}
        accessibilityRole="button" accessibilityLabel={`${partLabel[part]} ${formatPart(part, option)}`}
        accessibilityState={{ selected: i === center }} tabIndex={Platform.OS === "web" ? -1 : undefined}
        onPress={() => choose(i)} style={{ height: rowHeight, alignItems: "center", justifyContent: "center" }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[g.label, {
          color: i === center ? theme.colors.text : theme.colors.muted,
          fontSize: 19, fontWeight: i === center ? "600" : "400", fontVariant: ["tabular-nums"],
          opacity: Math.abs(i - center) > 1 ? 0.65 : 1,
        }]}>{formatPart(part, option)}</Text>
      </Pressable>)}
    </ScrollView>
    <View style={{ pointerEvents: "none", position: "absolute", left: 0, right: 0, bottom: padding,
      height: rowHeight, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border }} />
  </View>;
}

type DialogProps = { centerSelectedDate?: boolean; title: string; value?: string; initialDate?: string; onCancel: () => void } & WheelRules & (
  { onConfirm: (date: string) => void; onClear?: () => void; selection?: never; onConfirmMonths?: never } |
  { selection: readonly string[]; onConfirmMonths: (months: string[]) => void; onConfirm?: never; onClear?: never }
);

export function DatePickerDialog(props: DialogProps) {
  const { title, onCancel, onClear, onConfirm, onConfirmMonths, selection } = props;
  const today = useToday();
  const { theme, styles: g } = useAppTheme();
  const { height } = useWindowDimensions();
  const rows = height < 550 ? 3 : 5;
  const rules: WheelRules = props;
  const [draft, setDraft] = useState(() => wheelDate(props.value, props.initialDate ?? today, rules));
  const [selectedMonths, setSelectedMonths] = useState(() => [...(selection ?? [])]);
  const yearRef = useRef<WheelHandle>(null);
  const monthRef = useRef<WheelHandle>(null);
  const dayRef = useRef<WheelHandle>(null);
  const wheels = { month: monthRef, day: dayRef, year: yearRef };
  const getDraft = () => {
    let key = draft;
    for (const part of ["year", "month", "day"] as const) {
      const value = wheels[part].current?.currentValue();
      if (value !== undefined) key = setWheelPart(key, part, value, rules);
    }
    return key;
  };
  const selectedMonth = draft.slice(0, 7);
  const dialogWebProps = Platform.OS === "web" ? { role: "dialog" as const, "aria-modal": true, "aria-label": title } : {};
  const toggleMonth = () => {
    const month = getDraft().slice(0, 7);
    setSelectedMonths(previous => previous.includes(month) ? previous.filter(x => x !== month) : [...previous, month].sort());
  };
  return <HistoryModal visible transparent animationType="fade" onRequestClose={onCancel}>
    <SafeAreaView style={{ flex: 1, justifyContent: "center", backgroundColor: theme.colors.overlay, padding: theme.spacing.md }}>
      <Pressable accessible={false} tabIndex={-1} onPress={onCancel} style={StyleSheet.absoluteFill} />
      <View {...dialogWebProps} accessibilityViewIsModal onAccessibilityEscape={onCancel} style={[g.card, {
        width: "100%", maxWidth: 384, alignSelf: "center", padding: theme.spacing.md, gap: theme.spacing.sm, elevation: 8,
      }]}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing.sm }}>
          {props.centerSelectedDate ? <>
            <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}
              style={[g.sectionHeading, { flexShrink: 1 }]}>{title}</Text>
            <Text testID="jump-selected-date" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}
              style={[g.caption, { flex: 1, textAlign: "center" }]}>{wheelDateText(draft, props.monthOnly)}</Text>
          </> : <View style={{ flex: 1, gap: theme.spacing.xs }}>
            <Text accessibilityRole="header" style={g.sectionHeading}>{title}</Text>
            <Text style={g.caption}>{wheelDateText(draft, props.monthOnly)}</Text>
          </View>}
          <ModalCloseButton label="Close date picker" onPress={onCancel} />
        </View>
        {props.centerSelectedDate && <View testID="jump-title-divider" aria-hidden style={{
          height: StyleSheet.hairlineWidth, backgroundColor: theme.colors.border, marginHorizontal: theme.spacing.sm, opacity: 0.6,
        }} />}
        <View style={{ flexDirection: "row", gap: theme.spacing.xs }}>
          {parts.filter(part => !props.monthOnly || part !== "day").map(part => {
            const values = wheelOptions(draft, part, rules);
            const value = Number(draft.split("-")[part === "year" ? 0 : part === "month" ? 1 : 2]);
            return <Wheel key={part + ":" + values.join(",")} part={part} values={values} value={value}
              rows={rows} wheelRef={wheels[part]} onChange={next => setDraft(key => setWheelPart(key, part, next, rules))} />;
          })}
        </View>
        {selection && <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing.sm }}>
          <Text style={g.caption}>{selectedMonths.length} selected</Text>
          <Pressable {...fieldWebProps} accessibilityRole="button" onPress={toggleMonth} style={{ padding: theme.spacing.sm }}>
            <Text style={g.label}>{selectedMonths.includes(selectedMonth) ? "Remove month" : "Add month"}</Text>
          </Pressable>
        </View>}
        <View style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap", gap: theme.spacing.xs }}>
          {onClear && <Pressable {...fieldWebProps} accessibilityRole="button" onPress={onClear} style={{ marginRight: "auto", padding: theme.spacing.sm }}><Text style={g.label}>Clear date</Text></Pressable>}
          <Pressable {...fieldWebProps} accessibilityRole="button" onPress={onCancel} style={[
             { minHeight: 44, justifyContent: "center", paddingHorizontal: theme.spacing.sm },
             props.centerSelectedDate && { minWidth: 64, alignItems: "center", borderWidth: 1,
               borderColor: theme.colors.primaryAction, borderRadius: theme.radius.pill, paddingHorizontal: theme.spacing.md },
           ]}><Text style={g.label}>Cancel</Text></Pressable>
          <Pressable {...fieldWebProps} accessibilityRole="button" onPress={() => {
            if (onConfirmMonths) onConfirmMonths(selectedMonths);
            else onConfirm?.(getDraft());
          }} style={{ minWidth: 64, minHeight: 44, justifyContent: "center", alignItems: "center",
            borderRadius: theme.radius.pill, paddingHorizontal: theme.spacing.md, backgroundColor: theme.colors.primaryAction }}>
            <Text style={[g.label, { color: theme.colors.primaryActionText }]}>OK</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  </HistoryModal>;
}

export function DatePickerField({ label, value, onChange, disabled, optional, emptyText = "Choose date", hideLabel, initialDate, ...rules }: WheelRules & {
  label: string; value?: string | null; onChange: (date: string | null) => void; disabled?: boolean;
  optional?: boolean; emptyText?: string; hideLabel?: boolean; initialDate?: string;
}) {
  const [open, setOpen] = useState(false);
  const { theme, styles: g } = useAppTheme();
  const close = () => setOpen(false);
  const display = value ? wheelDateText(value, rules.monthOnly) : emptyText;
  return <View style={{ gap: theme.spacing.xs }}>
    {!hideLabel && <Text style={g.label}>{label}</Text>}
    <FieldButton accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: display }}
      accessibilityState={{ expanded: open, disabled }} disabled={disabled} onPress={() => setOpen(true)}
      style={[g.fieldAction, { paddingHorizontal: theme.spacing.md, flexDirection: "row", justifyContent: "space-between", gap: theme.spacing.sm, backgroundColor: theme.colors.surface }, disabled && g.disabled]}>
      <Text style={[g.body, { flexShrink: 1, color: value ? theme.colors.text : theme.colors.placeholder }]}>{display}</Text>
      <Text accessible={false} style={g.caption}>⌄</Text>
    </FieldButton>
    {open && <DatePickerDialog {...rules} title={label} value={value ?? undefined} initialDate={initialDate}
      onCancel={close} onConfirm={date => { close(); onChange(date); }}
      onClear={optional && value ? () => { close(); onChange(null); } : undefined} />}
  </View>;
}
