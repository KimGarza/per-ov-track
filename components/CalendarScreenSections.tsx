import { Animated, Image, Platform, Pressable, View, useWindowDimensions } from "react-native";
import { useState } from "react";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { SymbolView } from "expo-symbols";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { DailyVerseReference, VerseIconButton } from "./DailyVerse";
import { FreeAccessNotice } from "./FreeAccessNotice";
import { JournalIconButton } from "./JournalBook";
import { MenuButton } from "./SideMenu";
import { ShadowedCross, CardContour, verseRailArtwork, gothicBibleArtwork, openBibleArtwork } from "./DecorativeFrame";
import { VelvetSurface } from "./FaithBackdrop";
import { dailyVerse } from "@/utils/faith";
import { calendarViews, calendarViewLabels, type CalendarView } from "@/utils/calendarView";
import type { createCalendarScreenStyles } from "./calendarScreenStyles";

type Styles = ReturnType<typeof createCalendarScreenStyles>;

export function CalendarScreenHeader({ s, cardWidth, today, onVerse, onPrayer, onJournal }: {
  s: Styles; cardWidth: number; today: string; onVerse: () => void; onPrayer: () => void; onJournal: () => void;
}) {
  return (
          <View style={s.header}>
            <MenuButton />

            <View style={s.brandGroup}>
              <ShadowedCross style={s.brandCross} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={s.brand}>
                  Crimson Rhythm
                </Text>
                <DailyVerseReference day={today} onRead={onVerse} />
                {cardWidth < 510 && <FreeAccessNotice compact />}
              </View>
            </View>
            {cardWidth >= 510 && <FreeAccessNotice />}
            <JournalIconButton onPress={onJournal} />
            <VerseIconButton onPress={onPrayer} />
          </View>
  );
}

export function CalendarVerseCard({ s, bibleWidth, today, onOpen, textured = false }: {
  s: Styles; bibleWidth: number; today: string; onOpen: () => void; textured?: boolean;
}) {
  const { theme, styles: g } = useAppTheme();
  const verse = dailyVerse(today);
  return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Read today’s verse"
                onPress={onOpen}
                style={[g.card, g.framedCard, s.verse, { backgroundColor: theme.colors.calendarInterior }]}
              >
                {textured && <VelvetSurface rounded />}
                <CardContour strengthened={textured} />
                <Image accessible={false} source={verseRailArtwork} resizeMode="contain" style={s.verseLily} />
                <ShadowedCross style={s.verseCross} />
                <View style={s.verseCopy}>
                  <Text style={s.verseTitle}>Today’s verse</Text>
                  <Text style={s.verseText}>{verse.text}</Text>
                  <Text style={g.scriptureReference}>{verse.reference} · KJV</Text>
                </View>
                <View style={[s.verseIllustration, { width: bibleWidth }]}>
                  <Image accessible={false} source={theme.decoration === "celestial" ? gothicBibleArtwork : openBibleArtwork} resizeMode="contain" style={{ width: bibleWidth, height: Math.round(bibleWidth * 1136 / 1385), borderRadius: Math.max(0, theme.radius.card - theme.frame.inset) }} />
                </View>
              </Pressable>
  );
}

export function CalendarViewOptions({ s, view, defaultView, canSaveDefault, preferenceError, onSelect, onDefault, onClose }: {
  s: Styles; view: CalendarView; defaultView: CalendarView; canSaveDefault: boolean; preferenceError: boolean;
  onSelect: (view: CalendarView) => void; onDefault: (view: CalendarView) => void; onClose: () => void;
}) {
  const { theme, styles: g } = useAppTheme();
  const { height } = useWindowDimensions();
  const [drag] = useState(() => new Animated.Value(0));
  const dismissSwipe = Gesture.Pan().activeOffsetY([-14, 14]).failOffsetX([-24, 24]).runOnJS(true)
    .onStart(() => { drag.stopAnimation(); })
    .onUpdate(({ translationY }) => drag.setValue(translationY))
    .onEnd(({ translationY, velocityY }, success) => {
      const dismiss = success && (Math.abs(translationY) > 65 || Math.abs(translationY) > 20 && Math.abs(velocityY) > 600);
      Animated.spring(drag, { toValue: dismiss ? Math.sign(translationY) * height : 0,
        damping: 24, stiffness: 220, overshootClamping: true, useNativeDriver: Platform.OS !== "web" })
        .start(({ finished }) => { if (finished && dismiss) onClose(); });
    });
  return (
                <GestureDetector gesture={dismissSwipe}><Animated.View style={[g.card, s.optionsPanel, { transform: [{ translateY: drag }] }]}>
                  <View style={s.optionsInner}>
                    <Pressable accessibilityRole="button" accessibilityLabel="Close change layout" accessibilityState={{ expanded: true }} onPress={onClose} style={s.optionsTitle}>
                      <Image accessible={false} source={require("../assets/images/view-options-accent.png")} resizeMode="stretch" style={s.titleAccent} />
                      <Text style={s.optionsHeading}>Change Layout</Text>
                      <Image accessible={false} source={require("../assets/images/view-options-accent.png")} resizeMode="stretch" style={[s.titleAccent, { transform: [{ scaleX: -1 }] }]} />
                      <View accessible={false} pointerEvents="none" style={s.closeViewOptions}>
                        <Text style={[g.label, s.optionsText, { fontSize: 26 }]}>×</Text>
                      </View>
                    </Pressable>
                    <View style={s.optionsPicker}>
                      <View style={s.viewTabs}>
                        {calendarViews.map((option) => (
                          <View key={option} style={[s.viewTab, view === option && s.activeView]}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ selected: view === option }}
                              accessibilityLabel={`${calendarViewLabels[option]}${defaultView === option ? ", default view" : ""}`}
                              accessibilityActions={[{ name: "setDefault", label: "Set as default" }]}
                              onAccessibilityAction={({ nativeEvent }) => {
                                if (nativeEvent.actionName === "setDefault") onDefault(option);
                              }}
                              onPress={() => onSelect(option)}
                              onLongPress={() => onDefault(option)}
                              style={s.viewTabSelect}
                            >
                              <Text style={[g.tagText, s.optionsText]}>{calendarViewLabels[option]}</Text>
                              {defaultView === option && (
                                <View style={s.defaultView}>
                                  <SymbolView name={{ ios: "bookmark.fill", android: "bookmark", web: "bookmark" }} size={12} tintColor={theme.colors.viewOptions.action} />
                                  <Text style={[g.caption, s.optionsText, { fontStyle: "italic" }]}>Default</Text>
                                </View>
                              )}
                            </Pressable>
                            {canSaveDefault && view === option && defaultView !== option && (
                              <Pressable
                                accessibilityRole="button"
                                onPress={() => { onDefault(option); }}
                                hitSlop={{ top: 4, bottom: 8 }}
                                style={s.setDefaultAction}
                              >
                                <Text style={s.setDefaultLabel}>Set as default</Text>
                              </Pressable>
                            )}
                          </View>
                        ))}
                      </View>
                    </View>
                    {preferenceError && <Text accessibilityRole="alert" style={g.errorText}>Could not save your default view.</Text>}
                  </View>
                </Animated.View></GestureDetector>
                );
}
