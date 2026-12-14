import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AccessibilityInfo, Image, Keyboard, PanResponder, Platform, Pressable, ScrollView, StyleSheet,
  TextInput, View, type ImageSourcePropType, type ViewStyle,
} from "react-native";
import { Text } from "@/components/Themed";
import { designTokens } from "@/constants/Theme";
import { useRecordDraft } from "@/hooks/useRecordDraft";
import { journalLimits } from "@/server/api/sync-rules.mjs";
import { reportError } from "@/src/services/diagnostics";
import { DraftResetError } from "@/src/services/sync/engine";
import { parseDate, type DiaryPage, type DiaryStyle } from "@/utils/cycle";
import { DraftReview } from "./DraftReview";
import { EditSheet } from "./EditSheet";
import { HeaderIcon } from "./HeaderIcons";
import { JournalTools, defaultDiaryStyle } from "./JournalTools";
import { useCalendarOverlay } from "./SideMenu";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";

const openBook: ImageSourcePropType = require("../assets/images/journal/open-journal.webp");
const turnSheets: [ImageSourcePropType, ImageSourcePropType] = [
  require("../assets/images/journal/left-turn.webp"),
  require("../assets/images/journal/right-turn.webp"),
];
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
  if (number === 1)
    return { entry: page.entry, format: { ...record.format, title: page.title || undefined } };
  const pages = { ...record.format.pages };
  if (page.title || page.entry) pages[number] = page;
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
export function JournalBook({ onClose, initialDay }: { onClose: () => void; initialDay?: string }) {
  const { theme, styles: g } = useAppTheme();
  const { data, saveDiary, ready } = useCycleData();
  const today = useToday();
  const setOverlay = useCalendarOverlay();
  const firstDay = initialDay ?? today;
  const [{ day, number }, setAddress] = useState<PageAddress>({ day: firstDay, number: 1 });
  const savedRecord: BookRecord = {
    entry: data.diary?.[day] ?? "",
    format: data.diaryStyles?.[day] ?? defaultDiaryStyle,
  };
  const draft = useRecordDraft("diary:" + day, savedRecord, ready);
  const { format } = draft.value;
  const page = pageAt(draft.value, number);
  const [contents, setContents] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const lock = useRef(false);
  const future = day > today;
  const editable = !busy && draft.ready && !future;
  const contentsEntries = useMemo(() => {
    const dates = [...new Set([firstDay, today, ...Object.keys(data.diary ?? {}), ...Object.keys(data.diaryStyles ?? {})])];
    return dates.sort().reverse().map(date => {
      const style = data.diaryStyles?.[date];
      const last = Math.max(1, ...Object.keys(style?.pages ?? {}).map(Number));
      const include = date === firstDay || date === today || !!data.diary?.[date] || !!style?.title || last > 1;
      return {
        day: date,
        pages: Array.from({ length: include ? last : 0 }, (_, index) => ({
          day: date, number: index + 1, title: index === 0 ? style?.title : style?.pages?.[index + 1]?.title,
        })),
      };
    }).filter(group => group.pages.length);
  }, [data.diary, data.diaryStyles, firstDay, today]);

  useEffect(() => {
    setOverlay(true);
    return () => setOverlay(false);
  }, [setOverlay]);

  const persist = async () => {
    if (future || !draft.dirty) return;
    if (!draft.ready) throw new Error("Wait for your diary to load.");
    if (draft.value.entry === savedRecord.entry &&
        JSON.stringify(draft.value.format) === JSON.stringify(savedRecord.format)) {
      await draft.clear();
      return;
    }
    await saveDiary(day, draft.value.entry, draft.value.format, draft.commitGuard());
    draft.markSaved();
  };

  const save = async (close = false) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await persist();
      if (close) onClose();
      else setSaved(true);
    } catch (error) {
      reportError("journal-save", error);
      setError(error instanceof DraftResetError ? error.message : "Your page could not be saved. Please try again.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const canGoNext = !future && number < journalLimits.lastPage;
  const showPage = async (target: PageAddress, play: PlayTurn) => {
    if (lock.current || (target.day === day && target.number === number)) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await persist();
      Keyboard.dismiss();
      await play((target.day === day ? target.number < number : target.day < day) ? -1 : 1);
      setAddress(target);
      setSaved(false);
    } catch (error) {
      reportError("journal-page", error);
      setError(error instanceof DraftResetError ? error.message : "Your page could not be saved. Please try again.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const updatePage = (patch: Partial<DiaryPage>) => {
    const next = changePage(draft.value, number, patch);
    if (JSON.stringify(next.format.pages ?? {}).length > journalLimits.extraJsonLength) {
      setError("This date’s extra pages are full. Shorten an entry to make more room.");
      return;
    }
    setError("");
    setSaved(false);
    draft.setValue(current => changePage(current, number, patch));
  };

  const writingFont = format.font === "theme" ? theme.fonts.journal
    : format.font === "system" ? designTokens.fonts.body : format.font;
  // The imported paper is light in every theme. Use theme ink where it stays readable on that paper.
  const ink = format.ink === "rose" ? "#842438"
    : format.ink === "olive" ? "#35472B" : "#3A2023";
  const highlight = format.highlight === "rose" ? "#FFE2E266"
    : format.highlight === "sage" ? "#DCE9CA88" : "transparent";
  const hasPrevious = number > 1;
  const chooseContentsPage = (target: PageAddress, play: PlayTurn) => {
    if (target.day === day && target.number === number) {
      setContents(false);
      return;
    }
    void showPage(target, play);
  };

  return (
    <EditSheet primary title="My little journal" busy={busy} onClose={() => { void save(true); }}
      footer={<View style={{ gap: theme.spacing.sm }}>
        {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
        <Pressable accessibilityRole="button" disabled={!editable}
          onPress={() => { void save(); }} style={[g.button, !editable && g.disabled]}>
          <Text style={g.buttonText}>{busy ? "Saving your page…" : saved ? "✓ Page saved" : "Save journal page"}</Text>
        </Pressable>
      </View>}
    >
      <DraftReview draft={draft}>
        <Text style={g.body}>{pageAt(savedRecord, number).entry || "No saved journal text"}</Text>
      </DraftReview>
      {!!draft.error && <Text accessibilityRole="alert" style={g.errorText}>{draft.error}</Text>}
      <Text style={[g.heading, { textAlign: "center", fontSize: 23, marginBottom: theme.spacing.sm }]}>
        {dateLabel(day)} · Page {number}
      </Text>
      {future && <Text style={g.caption}>Future dates are read-only.</Text>}
      <JournalTools value={format} disabled={!editable}
        onChange={value => {
          draft.setValue(previous => ({ ...previous, format: { ...previous.format, font: value.font, ink: value.ink, highlight: value.highlight } }));
          setSaved(false);
        }}
      />
      <JournalSpread
        canGoBack={!busy && draft.ready && hasPrevious}
        canGoNext={!busy && draft.ready && canGoNext}
        onTurn={(direction, play) => { void showPage({ day, number: number + direction }, play); }}
      >
        {play => <>
          <View style={spread.leftPage}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: contents }} disabled={busy}
              onPress={() => setContents(value => !value)} style={spread.contentsButton}>
              <Text style={spread.paperLabel}>Contents</Text>
            </Pressable>
            {contents && <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
              {contentsEntries.map(group => (
                <View key={group.day} style={spread.contentsGroup}>
                  <Text style={spread.paperDate}>{dateLabel(group.day, true)}</Text>
                  {group.pages.map(item => (
                    <Pressable key={item.number} accessibilityRole="button" disabled={busy}
                      accessibilityState={{ selected: item.day === day && item.number === number }}
                      onPress={() => chooseContentsPage(item, play)} style={spread.contentsRow}>
                      <Text style={spread.paperLabel}>Page {item.number}{item.title ? ` · ${item.title}` : ""}</Text>
                    </Pressable>
                  ))}
                </View>
              ))}
            </ScrollView>}
          </View>
          <View style={[spread.rightPage, { backgroundColor: highlight }]}>
            <TextInput
              accessibilityLabel="Journal page title" value={page.title} editable={editable}
              maxLength={journalLimits.titleLength} placeholder="Title (optional)"
              placeholderTextColor="#76564B" onChangeText={title => updatePage({ title })}
              style={[spread.titleInput, { color: ink, fontFamily: writingFont }]}
            />
            <TextInput
              key={day + ":" + number}
              accessibilityLabel="Diary entry" editable={editable} multiline value={page.entry}
              maxLength={number === 1 ? 20000 : journalLimits.pageLength}
              placeholder="What is on your heart today?" placeholderTextColor="#76564B"
              onChangeText={entry => updatePage({ entry })}
              style={[spread.writingInput, { fontFamily: writingFont, color: ink }]}
            />
          </View>
        </>}
      </JournalSpread>
    </EditSheet>
  );
}

function JournalSpread({ canGoBack, canGoNext, onTurn, children }: {
  canGoBack: boolean;
  canGoNext: boolean;
  onTurn: (direction: number, play: PlayTurn) => void;
  children: (play: PlayTurn) => ReactNode;
}) {
  const [width, setWidth] = useState(0);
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
      accessible={!lower} tabIndex={lower ? -1 : 0}
      style={[spread.corner, direction < 0 ? spread.leftCorner : spread.rightCorner,
        lower ? spread.bottomCorner : spread.topCorner]}
      onPress={() => turn(direction)}
    >
      {!lower && <Text style={spread.cornerLabel}>{direction < 0 ? "‹" : "›"}</Text>}
    </Pressable>
  );

  return <View
    {...(Platform.OS !== "web" ? swipe.panHandlers : {})}
    onLayout={event => setWidth(event.nativeEvent.layout.width)} style={spread.book}
  >
    <Image source={openBook} accessible={false} resizeMode="stretch" style={spread.openBook} />
    {width > 0 && turnSheets.map((source, sheet) => {
      const index = frame?.sheet === sheet ? frame.index : 0;
      return <View key={sheet} pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: frame?.sheet === sheet ? 1 : 0 }]}>
        <Image
          source={source} accessible={false} resizeMode="stretch" fadeDuration={0}
          onLoad={() => setLoaded(value => value.map((ready, which) => ready || which === sheet))}
          style={{ position: "absolute", width: width * 4, height: height * 4,
            left: -(index % 4) * width, top: -Math.floor(index / 4) * height }}
        />
      </View>;
    })}
    {!frame && children(play)}
    {!frame && canGoBack && <>{corner(-1)}{corner(-1, true)}</>}
    {!frame && canGoNext && <>{corner(1)}{corner(1, true)}</>}
  </View>;
}

const pageBox: ViewStyle = { position: "absolute", top: "13%", bottom: "11%", width: "39%", overflow: "hidden" };
const spread = StyleSheet.create({
  book: { aspectRatio: bookRatio, width: "100%", position: "relative", overflow: "hidden" },
  openBook: { width: "100%", height: "100%", position: "absolute" },
  leftPage: { ...pageBox, left: "9%" },
  rightPage: { ...pageBox, right: "8%", paddingHorizontal: 3 },
  titleInput: { minHeight: 30, padding: 0, fontSize: 15, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#927461" },
  writingInput: { flex: 1, minHeight: 0, paddingHorizontal: 0, paddingVertical: 4, fontSize: 16, textAlignVertical: "top" },
  contentsButton: { minHeight: 32, justifyContent: "center", alignSelf: "flex-start", paddingHorizontal: 4 },
  contentsGroup: { paddingHorizontal: 4, marginBottom: 6 },
  contentsRow: { minHeight: 32, justifyContent: "center" },
  paperDate: { fontSize: 11, fontWeight: "600", color: "#644A3D" },
  paperLabel: { fontSize: 13, color: "#3A2023" },
  corner: { position: "absolute", width: 28, height: 34, alignItems: "center", justifyContent: "center" },
  leftCorner: { left: "3%" },
  rightCorner: { right: "3%" },
  topCorner: { top: "6%" },
  bottomCorner: { bottom: "5%" },
  cornerLabel: { color: "#644A3D", fontSize: 22 },
});
