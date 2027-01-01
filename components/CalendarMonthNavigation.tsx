import { useMemo, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { fieldWebProps } from "./FieldBox";
import { Text } from "./Themed";
import { TitleFlourish } from "./DecorativeFrame";
import { useAppTheme } from "./ThemeProvider";
import { calendarGridStyles } from "./calendarGridStyles";

export function MonthNavigation({
  month,
  onChange,
  onTitlePress,
  datePicker = false,
  headerActions,
  navigation,
}: {
  month: Date;
  onChange: (month: Date) => void;
  onTitlePress?: () => void;
  datePicker?: boolean;
  navigation?: { title: string; subtitle?: string; previous?: () => void; next?: () => void; unit: "cycle" | "month" };
  headerActions?: {
    leading: ReactNode;
    trailing: ReactNode;
    notice?: ReactNode;
    compact: boolean;
    titleSize: number;
    actionInset: number;
    titleInset: number;
  };
}) {
  const { theme } = useAppTheme();
  const s = useMemo(() => calendarGridStyles(theme), [theme]);
  const monthLabel = navigation?.title ?? month.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const title = (
    <Pressable
      {...(datePicker ? fieldWebProps : {})}
      accessibilityRole={onTitlePress ? "button" : "header"}
      accessibilityLabel={onTitlePress ? `${monthLabel}, open calendar` : monthLabel}
      onPress={onTitlePress}
      disabled={!onTitlePress}
      style={s.monthTitle}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 5,
          width: "100%",
        }}
      >
        <TitleFlourish small compact={headerActions?.compact} />
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit={!headerActions || headerActions.compact || navigation?.unit === "cycle"}
          minimumFontScale={headerActions?.compact ? 0.75 : undefined}
          style={[
            s.month,
            { flexShrink: 1, minWidth: 0 },
            headerActions && { fontSize: headerActions.titleSize, lineHeight: Math.ceil(headerActions.titleSize * 1.17) },
          ]}
        >
          {monthLabel}
        </Text>
        <TitleFlourish small mirrored compact={headerActions?.compact} />
      </View>
      {navigation?.subtitle && <Text style={{ fontSize: 12, textAlign: "center", color: theme.colors.text }}>{navigation.subtitle}</Text>}
    </Pressable>
  );
  const previous = (
    <Pressable
      {...(datePicker ? fieldWebProps : {})}
      accessibilityRole="button"
      accessibilityLabel={`Previous ${navigation?.unit ?? "month"}`}
      disabled={!!navigation && !navigation.previous}
      accessibilityState={{ disabled: !!navigation && !navigation.previous }}
      onPress={navigation ? navigation.previous : () => onChange(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
      hitSlop={headerActions?.compact ? { left: 4, right: 4 } : undefined}
      style={[s.arrow, headerActions?.compact && s.compactArrow, !!navigation && !navigation.previous && { opacity: theme.opacity.disabled }]}
    >
      <Text style={s.arrowText}>‹</Text>
    </Pressable>
  );
  const next = (
    <Pressable
      {...(datePicker ? fieldWebProps : {})}
      accessibilityRole="button"
      accessibilityLabel={`Next ${navigation?.unit ?? "month"}`}
      disabled={!!navigation && !navigation.next}
      accessibilityState={{ disabled: !!navigation && !navigation.next }}
      onPress={navigation ? navigation.next : () => onChange(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
      hitSlop={headerActions?.compact ? { left: 4, right: 4 } : undefined}
      style={[s.arrow, headerActions?.compact && s.compactArrow, !!navigation && !navigation.next && { opacity: theme.opacity.disabled }]}
    >
      <Text style={s.arrowText}>›</Text>
    </Pressable>
  );
  return (
    <>
      {headerActions && (
        <View style={[s.monthActions, { marginHorizontal: headerActions.actionInset }]}>
          {headerActions.leading}
          {headerActions.notice}
          {headerActions.trailing}
        </View>
      )}
      {headerActions && <View style={{ height: 1, backgroundColor: theme.colors.border, opacity: 0.5, marginHorizontal: headerActions.actionInset }} />}
      <View style={[s.monthRow, headerActions && { marginHorizontal: headerActions.titleInset }]}>
        {previous}
        {title}
        {next}
      </View>
    </>
  );
}
