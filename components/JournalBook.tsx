import { useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo, BackHandler, Image, Keyboard, KeyboardAvoidingView, PanResponder, Platform, Pressable, ScrollView, StyleSheet,
  TextInput, View, type ImageSourcePropType, type ViewStyle,
} from "react-native";
import { Text } from "@/components/Themed";
import Svg, { Defs, FeColorMatrix, Filter, G, Image as SvgImage, Path } from "react-native-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRecordDraft } from "@/hooks/useRecordDraft";
import { journalLimits } from "@/server/api/sync-rules.mjs";
import { reportError } from "@/src/services/diagnostics";
import { DraftResetError } from "@/src/services/sync/engine";
import { parseDate, type DiaryPage, type DiaryStyle } from "@/utils/cycle";
import { FaithBackdrop } from "./FaithBackdrop";
import { HeaderIcon } from "./HeaderIcons";
import { JournalTools, defaultDiaryStyle, diaryFont, diaryHighlight, diaryInk } from "./JournalTools";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";

const openBook: ImageSourcePropType = require("../assets/images/journal/open-journal.webp");
const turnSheets: [ImageSourcePropType, ImageSourcePropType] = [
  require("../assets/images/journal/left-turn.webp"),
  require("../assets/images/journal/right-turn.webp"),
];
const backgroundDaisy = require("../assets/images/grace-and-bloom/single-daisy.png");
const singleCorner = require("../assets/images/journal/single-daisy-corner.webp");
const doubleCorner = require("../assets/images/journal/double-daisy-corner.webp");
const paperPlaceholder = "#9E796D";
const bookRatio = 1188 / 780;
const blankPage: DiaryPage = { entry: "", title: "" };
type PlayTurn = (direction: number) => Promise<void>;
type PageAddress = { day: string; number: number };
type BookRecord = { entry: string; format: DiaryStyle };

function dateLabel(day: string, short = false) {
  return parseDate(day).toLocaleDateString("en-US", {
    month: short ? "short" : "long", day: "numeric", year: "numeric",
  });
}

function pageAt(record: BookRecord, number: number): DiaryPage {
  return number === 1
    ? { entry: record.entry, title: record.format.title ?? "" }
    : record.format.pages?.[number] ?? blankPage;
}

function changePage(record: BookRecord, number: number, patch: Partial<DiaryPage>): BookRecord {
  const page = { ...pageAt(record, number), ...patch };
  if (number > 1 && !page.style && !record.format.pages?.[number] && (page.entry || page.title))
    page.style = defaultDiaryStyle;
  if (number === 1)
    return { entry: page.entry, format: { ...record.format, title: page.title || undefined } };
  const pages = { ...record.format.pages };
  const customStyle = page.style && (page.style.font !== defaultDiaryStyle.font ||
    page.style.ink !== defaultDiaryStyle.ink || page.style.highlight !== defaultDiaryStyle.highlight);
  if (page.title || page.entry || customStyle) pages[number] = page;
  else delete pages[number];
  return { ...record, format: { ...record.format, pages: Object.keys(pages).length ? pages : undefined } };
}

export function JournalIconButton({ onPress }: { onPress: () => void }) {
  const { theme } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open diary"
      onPress={onPress}
      style={{
        width: 44,
        height: 44,
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <HeaderIcon name="journal" color={theme.colors.onBackground} />
    </Pressable>
  );
}
export function JournalBook({ onClose, initialDay, openForReview = false }: {
  onClose: () => void;
  initialDay?: string;
  openForReview?: boolean;
}) {
  const { theme, name, styles: g, journalBackground } = useAppTheme();
  const { data, saveDiary, ready } = useCycleData();
  const today = useToday();
  const firstDay = initialDay ?? today;
  const [{ day, number }, setAddress] = useState<PageAddress>({
    day: firstDay, number: openForReview ? 1 : 0,
  });
  const [activePage, setActivePage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [inputError, setInputError] = useState("");
  const navigating = useRef(false);
  const saving = useRef<Promise<void> | undefined>(undefined);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const savedRecord: BookRecord = {
    entry: data.diary?.[day] ?? "",
    format: data.diaryStyles?.[day] ?? defaultDiaryStyle,
  };
  const draft = useRecordDraft("diary:" + day, savedRecord, ready);
  const format = draft.value.format;
  const front = number === 0;
  const future = day > today;
  const editable = !busy && draft.ready && !future && !front;
  const paperWidth = viewport.width
    ? Math.min(viewport.width - (viewport.width > 650 ? 48 : 12), Math.max(550, (viewport.height - 140) * bookRatio), 1200)
    : 1200;

  const contentsEntries = useMemo(() => {
    const dates = [...new Set([firstDay, today, ...Object.keys(data.diary ?? {}), ...Object.keys(data.diaryStyles ?? {})])];
    return dates.sort().reverse().flatMap(date => {
      const style = data.diaryStyles?.[date];
      const last = Math.max(1, ...Object.keys(style?.pages ?? {}).map(Number));
      if (date !== firstDay && date !== today && !data.diary?.[date] && !style?.title && last === 1) return [];
      return Array.from({ length: last }, (_, index) => ({
        day: date, number: index + 1, title: index === 0 ? style?.title : style?.pages?.[index + 1]?.title,
      }));
    });
  }, [data.diary, data.diaryStyles, firstDay, today]);

  const persist = async () => {
    while (saving.current) await saving.current;
    const pending = draft.pendingCommit();
    if (!pending || future) return;
    const { value, guard } = pending;
    const transaction = (async () => {
      await saveDiary(day, value.entry, value.format, guard);
      draft.markSaved(value, value);
    })();
    saving.current = transaction;
    try {
      await transaction;
      setSaveError("");
    } finally {
      saving.current = undefined;
    }
  };

  const showSaveError = (error: unknown) => {
    reportError("journal-save", error);
    setSaveError(error instanceof DraftResetError ? error.message : "Your page could not be saved. Try again.");
  };

  const autosave = useEffectEvent(() => {
    if (!navigating.current) void persist().catch(showSaveError);
  });
  useEffect(() => {
    if (!draft.dirty || !draft.ready || future) return;
    const timer = setTimeout(() => autosave(), 650);
    return () => clearTimeout(timer);
  }, [draft.value, draft.dirty, draft.ready, future]);

  const navigate = async (action: () => void | Promise<void>) => {
    if (navigating.current) return;
    navigating.current = true;
    setBusy(true);
    try {
      await persist();
      Keyboard.dismiss();
      await action();
      setInputError("");
    } catch (error) {
      showSaveError(error);
    } finally {
      navigating.current = false;
      setBusy(false);
    }
  };
  const close = useEffectEvent(() => { void navigate(onClose); });
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => subscription.remove();
  }, []);

  const showPage = (target: PageAddress, play: PlayTurn, direction: number) => {
    void navigate(async () => {
      await play(direction);
      setActivePage(target.number || 1);
      const firstOnSpread = target.number > 0 ? 2 * Math.ceil(target.number / 2) - 1 : 0;
      setAddress({ day: target.day, number: firstOnSpread });
    });
  };

  const updateRecord = (change: (previous: BookRecord) => BookRecord) => {
    if (navigating.current) return;
    const next = change(draft.pendingCommit()?.value ?? draft.value);
    if (JSON.stringify(next.format.pages ?? {}).length > journalLimits.extraJsonLength) {
      setInputError("This date’s extra pages are full. Shorten an entry to make more room.");
      return;
    }
    setInputError("");
    draft.setValue(next);
  };
  const updatePage = (pageNumber: number, patch: Partial<DiaryPage>) =>
    updateRecord(previous => changePage(previous, pageNumber, patch));

  const writingPage = (pageNumber: number, right: boolean) => {
    const page = pageAt(draft.value, pageNumber);
    const pageStyle = formatFor(format, pageNumber);
    const location = right ? "Right" : "Left";
    const ink = diaryInk[pageStyle.ink];
    const writingFont = diaryFont(pageStyle.font);
    const focus = () => setActivePage(pageNumber);
    return <View key={pageNumber} style={[right ? spread.rightPage : spread.leftPage, { backgroundColor: diaryHighlight[pageStyle.highlight] }]}>
      <TextInput accessibilityLabel={location + " page title"} value={page.title} editable={editable}
        maxLength={journalLimits.titleLength} placeholder="Title (optional)" placeholderTextColor={paperPlaceholder}
        onFocus={focus} onChangeText={title => updatePage(pageNumber, { title })}
        style={[spread.titleInput, { color: ink, fontFamily: writingFont }]} />
      <View pointerEvents="none" style={spread.titleLine}>
        <Svg width="100%" height={5} viewBox="0 0 120 5" preserveAspectRatio="none">
          <Path d={right ? "M0 1 C9 1 15 4 34 4 H120" : "M0 4 H86 C105 4 111 1 120 1"}
            stroke={paperPlaceholder} strokeWidth={0.6} fill="none" />
        </Svg>
      </View>
      <Text style={spread.paperDate}>{dateLabel(day, true)}</Text>
      <TextInput accessibilityLabel={location + " diary entry"} editable={editable} multiline value={page.entry}
        maxLength={pageNumber === 1 ? 20000 : journalLimits.pageLength} placeholder="What is on your heart today?"
        placeholderTextColor={paperPlaceholder} onFocus={focus}
        onChangeText={entry => updatePage(pageNumber, { entry })}
        style={[spread.writingInput, { fontFamily: writingFont, color: ink }]} />
    </View>;
  };

  return (
    <View onLayout={({ nativeEvent: { layout: { width, height } } }) =>
      setViewport(current => current.width === width && current.height === height ? current : { width, height })}
      style={[g.screen, { backgroundColor: theme.colors.background }]}>
      <FaithBackdrop />
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={[spread.surface, { backgroundColor: journalBackground, maxWidth: paperWidth + 24 }]}>
            {name === "grace" && <View pointerEvents="none" style={spread.backgroundFlower}>
              <Image accessible={false} source={backgroundDaisy} resizeMode="contain" style={{ width: "100%", height: "100%" }} />
            </View>}
            <View style={spread.header}>
              <View style={spread.headingRow}>
                <Text accessibilityRole="header" style={[g.heading, { fontSize: 27 }]}>My Little Journal</Text>
                <Svg width={22} height={22} viewBox="0 0 24 24" accessible={false}>
                  <Path fill={theme.colors.rose} fillRule="evenodd"
                    d="M17 2l5 5-3 3-3 9-13 3 3-13 8-4 3-3ZM5 19l7-7a2 2 0 1 0-1-1l-7 7-.5 2 1.5-1Z" />
                </Svg>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close journal" disabled={busy}
                onPress={() => { void navigate(onClose); }} style={spread.closeButton}>
                <Text style={{ color: theme.colors.text, fontSize: 28 }}>×</Text>
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={spread.screenContent}>
              {future && !front && <Text style={g.caption}>Future dates are read-only.</Text>}
              <JournalTools value={formatFor(format, activePage)} disabled={!editable}
                onChange={value => {
                  if (navigating.current) return;
                  const { font, ink, highlight } = value;
                  if (activePage === 1) {
                    updateRecord(previous => {
                      const { font: oldFont, ink: oldInk, highlight: oldHighlight, pages } = previous.format;
                      // Preserve lettering on entries written before each page could have its own style.
                      const retained = pages && Object.fromEntries(Object.entries(pages).map(([key, page]) => [
                        key, page.style ? page : { ...page, style: { font: oldFont, ink: oldInk, highlight: oldHighlight } },
                      ]));
                      return { ...previous, format: { ...previous.format, pages: retained, font, ink, highlight } };
                    });
                  } else {
                    updatePage(activePage, { style: { font, ink, highlight } });
                  }
                }} />
              {!!(saveError || inputError || draft.error) && <View style={spread.saveMessage}>
                <Text accessibilityRole="alert" style={g.errorText}>{saveError || inputError || draft.error}</Text>
                {!!saveError && <Pressable accessibilityRole="button" disabled={busy} onPress={() => { void navigate(() => {}); }}>
                  <Text style={g.label}>Retry</Text>
                </Pressable>}
              </View>}
              <View style={{ width: "100%", maxWidth: paperWidth }}>
                <JournalSpread color={theme.colors.calendarEdge}
                  canGoBack={!busy && draft.ready && !front}
                  canGoNext={!busy && draft.ready && (front || (!future && number + 1 < journalLimits.lastPage))}
                  onTurn={(direction, play) => showPage({
                    day, number: front ? 1 : direction < 0 ? Math.max(0, number - 2) : number + 2,
                  }, play, direction)}
                >
                  {play => <>
                    <PageFlowers />
                    {front ? <>
                      <View style={spread.leftPage}>
                        <Text accessibilityRole="header" style={spread.contentsHeading}>Contents</Text>
                        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
                          {contentsEntries.map(item => (
                            <Pressable key={item.day + ":" + item.number} accessibilityRole="button" disabled={busy}
                              onPress={() => showPage(item, play, 1)} style={spread.contentsRow}>
                              <Text style={spread.paperLabel}>{item.number}. {dateLabel(item.day, true)}</Text>
                              {!!item.title && <Text style={spread.paperDate}>{item.title}</Text>}
                            </Pressable>
                          ))}
                        </ScrollView>
                      </View>
                      <View style={spread.rightPage}>
                        <Pressable accessibilityRole="button" disabled={busy || !draft.ready}
                          onPress={() => showPage({ day: today, number: 1 }, play, 1)} style={spread.contentsRow}>
                          <Text style={spread.paperLabel}>Open today’s pages</Text>
                        </Pressable>
                      </View>
                    </> : <>{writingPage(number, false)}{writingPage(number + 1, true)}</>}
                  </>}
                </JournalSpread>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

function formatFor(format: DiaryStyle, page: number) {
  if (page === 1) return format;
  const existing = format.pages?.[page];
  return existing ? existing.style ?? format : defaultDiaryStyle;
}

function PageFlowers() {
  return <View accessible={false} pointerEvents="none" style={StyleSheet.absoluteFill}>
    <Image source={singleCorner} resizeMode="contain" style={[spread.flourish, spread.flourishTop, spread.flourishLeft]} />
    <Image source={singleCorner} resizeMode="contain"
      style={[spread.flourish, spread.flourishTop, spread.flourishRight, { transform: [{ scaleX: -1 }] }]} />
    <Image source={doubleCorner} resizeMode="contain"
      style={[spread.flourish, spread.flourishBottom, spread.flourishLeft, { transform: [{ scaleX: -1 }] }]} />
    <Image source={doubleCorner} resizeMode="contain" style={[spread.flourish, spread.flourishBottom, spread.flourishRight]} />
  </View>;
}

// Keep the original lightness variation while shifting the dark cover and ribbon
// toward the frame color. White paper stays close to its original warm tone.
function tintMatrix(color: string) {
  const channels = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255);
  const luma = [0.213, 0.715, 0.072];
  const ink = 0.20;
  return [...channels.flatMap((channel, i) => {
    const shadow = 0.14 + channel * 0.36;
    const paper = [1, 0.965, 0.91][i];
    return [...luma.map((weight, j) => weight * (paper - shadow - ink) + (i === j ? ink : 0)), 0, shadow];
  }), 0, 0, 0, 1, 0];
}

function JournalSpread({ color, canGoBack, canGoNext, onTurn, children }: {
  color: string;
  canGoBack: boolean;
  canGoNext: boolean;
  onTurn: (direction: number, play: PlayTurn) => void;
  children: (play: PlayTurn) => ReactNode;
}) {
  const [width, setWidth] = useState(0);
  const filterId = "journal-tint-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const tint = useMemo(() => tintMatrix(color), [color]);
  const [loaded, setLoaded] = useState([false, false]);
  const [reduce, setReduce] = useState(true);
  const [frame, setFrame] = useState<{ sheet: number; index: number }>();
  const [turnRequest, setTurnRequest] = useState<{ sheet: number; finish: () => void }>();

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduce(value); }).catch(() => {});
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      active = false;
      listener.remove();
    };
  }, []);

  useEffect(() => {
    if (!turnRequest) return;
    const { sheet, finish } = turnRequest;
    let start: number | undefined;
    let id: number;
    const tick = (now: number) => {
      start ??= now;
      const index = Math.floor((now - start) / 36);
      if (index >= 16) {
        setFrame(undefined);
        setTurnRequest(undefined);
        finish();
        return;
      }
      setFrame(current => current?.sheet === sheet && current.index === index ? current : { sheet, index });
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(id);
      finish();
    };
  }, [turnRequest]);

  const play = useCallback((direction: number) => {
    const sheet = direction < 0 ? 0 : 1;
    if (reduce || !loaded[sheet]) return Promise.resolve();
    return new Promise<void>(finish => setTurnRequest({ sheet, finish }));
  }, [loaded, reduce]);

  const turn = useCallback((direction: number) => {
    if (direction < 0 ? canGoBack : canGoNext) onTurn(direction, play);
  }, [canGoBack, canGoNext, onTurn, play]);
  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) =>
      Math.abs(gesture.dx) > 22 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.8,
    onPanResponderRelease: (_event, gesture) => {
      if (Math.abs(gesture.dx) > 50 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5)
        turn(gesture.dx > 0 ? -1 : 1);
    },
  }), [turn]);

  const height = width / bookRatio;
  const corner = (direction: number, lower = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={direction < 0 ? "Previous journal page" : "Next journal page"}
      accessible={!lower} aria-hidden={lower} importantForAccessibility={lower ? "no" : "auto"} tabIndex={lower ? -1 : 0}
      style={[spread.corner, direction < 0 ? spread.leftCorner : spread.rightCorner,
        lower ? spread.bottomCorner : spread.topCorner]}
      onPress={() => turn(direction)}
    />
  );

  return <View
    {...(Platform.OS !== "web" ? swipe.panHandlers : {})}
    onLayout={event => setWidth(event.nativeEvent.layout.width)} style={spread.book}
  >
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {width > 0 && <Svg width={width} height={height} accessible={false}>
        <Defs><Filter id={filterId} x="0%" y="0%" width="100%" height="100%">
          <FeColorMatrix type="matrix" values={tint.join(" ")} />
        </Filter></Defs>
        <G filter={`url(#${filterId})`}>
          {frame ? <SvgImage href={turnSheets[frame.sheet]} width={width * 4} height={height * 4}
            x={-(frame.index % 4) * width} y={-Math.floor(frame.index / 4) * height} preserveAspectRatio="none" />
            : <SvgImage href={openBook} width={width} height={height} preserveAspectRatio="none" />}
        </G>
      </Svg>}
      {turnSheets.map((source, sheet) => <Image key={sheet} source={source} accessible={false} fadeDuration={0}
        onLoad={() => setLoaded(value => value.map((ready, which) => ready || which === sheet))}
        style={spread.preload} />)}
    </View>
    {!frame && children(play)}
    {!frame && canGoBack && <>{corner(-1)}{corner(-1, true)}</>}
    {!frame && canGoNext && <>{corner(1)}{corner(1, true)}</>}
  </View>;
}

const pageBox: ViewStyle = { position: "absolute", top: "13%", bottom: "14%", width: "36%", overflow: "hidden" };
const focusStyle = Platform.OS === "web" ? { outlineWidth: 0 } : {};
const spread = StyleSheet.create({
  surface: { flex: 1, alignSelf: "center", width: "100%", overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 7, paddingTop: 5 },
  headingRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  closeButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  screenContent: { alignItems: "center", paddingHorizontal: 7, paddingTop: 4, paddingBottom: 16 },
  backgroundFlower: { position: "absolute", width: "49%", aspectRatio: 2 / 3, right: "-10%", top: "-2%" },
  saveMessage: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingBottom: 6 },
  book: { aspectRatio: bookRatio, width: "100%", position: "relative", overflow: "hidden" },
  preload: { position: "absolute", width: 1, height: 1, opacity: 0 },
  leftPage: { ...pageBox, left: "11%" },
  rightPage: { ...pageBox, right: "11%" },
  titleInput: { ...focusStyle, height: 23, padding: 0, fontSize: 15, borderWidth: 0 },
  titleLine: { height: 5, marginTop: -3 },
  writingInput: { ...focusStyle, flex: 1, minHeight: 0, paddingHorizontal: 0, paddingVertical: 3, fontSize: 16, borderWidth: 0, textAlignVertical: "top" },
  contentsHeading: { fontFamily: "CormorantGaramond", fontSize: 19, color: "#3A2023", marginBottom: 2 },
  contentsRow: { minHeight: 32, paddingVertical: 3, justifyContent: "center" },
  paperDate: { fontSize: 10, color: "#644A3D" },
  paperLabel: { fontSize: 13, color: "#3A2023" },
  flourish: { position: "absolute", width: "11%", height: "14%", opacity: 0.23 },
  flourishTop: { top: "8%" },
  flourishBottom: { bottom: "8%" },
  flourishLeft: { left: "6.5%" },
  flourishRight: { right: "6.5%" },
  corner: { position: "absolute", width: "7%", height: "14%", minWidth: 22, minHeight: 22 },
  leftCorner: { left: "3%" },
  rightCorner: { right: "3%" },
  topCorner: { top: "6%" },
  bottomCorner: { bottom: "5%" },
});
