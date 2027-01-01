import { type ComponentRef, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet,
  View, useWindowDimensions,
} from "react-native";
import { Text } from "@/components/Themed";
import Svg, { Path } from "react-native-svg";
import { SymbolView } from "expo-symbols";
import { SafeAreaView } from "react-native-safe-area-context";
import { useBrowserBackGuard } from "@/hooks/useBrowserBackGuard";
import { usePreventRemove } from "expo-router/react-navigation";
import { useAuth } from "@/src/providers/AuthProvider";
import { useSubscription } from "@/src/providers/SubscriptionProvider";
import { useEncryptedJournal } from "@/hooks/useEncryptedJournal";
import { ActionButton } from "./ActionButton";
import { useRecordDraft } from "@/hooks/useRecordDraft";
import { maxJournalRuns } from "@/server/api/journal-marks.mjs";
import { journalLimits } from "@/server/api/sync-rules.mjs";
import { reportError } from "@/src/services/diagnostics";
import { DraftResetError } from "@/src/services/sync/engine";
import { type DiaryFormatting, type DiaryPage, type DiaryStyle } from "@/utils/cycle";
import { adjustJournalFonts, changedJournalRange, styleJournalRange, type JournalRecord } from "@/utils/journalFormatting";
import { JournalInputStyles, JournalPage, JournalPageEditActions, type JournalSelection, type JournalTextField } from "./JournalPage";
import { FaithBackdrop } from "./FaithBackdrop";
import { HeaderIcon } from "./HeaderIcons";
import { JournalTools, defaultDiaryStyle } from "./JournalTools";
import { useAppTheme } from "./ThemeProvider";
import { useToday } from "./useToday";
import { JournalHeader, journalPaperWidth, journalIsCompact, journalTopGap } from "./JournalHeader";
import { JournalCover, JournalTesting } from "./JournalCover";
import { useDevShortcut } from "@/hooks/useDevShortcut";
import { DecisionDialog } from "./DecisionDialog";
import { OptionPopover, type AnchorRect } from "./OptionPopover";

import { bookLeftInset, bookRatio, bookTopInset, JournalSpread, type PlayTurn } from "./JournalSpread";
import { JournalContents, JournalContentsPagination } from "./JournalContents";
import { pagesIn } from "@/src/services/journalRecords";
import { contentsFor, dateLabel, filterContents, nextJournalPage, contentsSlots, type PageAddress } from "@/utils/journalContents";

type JournalDestination = "close" | "contents" | "lock" | "change" |
  { kind: "activate"; page: number; field: JournalTextField; addDate?: boolean } |
  { kind: "turn"; target: PageAddress; play: PlayTurn; direction: number };

const blankPage: DiaryPage = { entry: "", title: "" };

function pageAt(record: JournalRecord, number: number): DiaryPage {
  return number === 1
    ? {
      entry: record.entry, title: record.format.title ?? "", dated: record.format.dated, displayDate: record.format.displayDate,
      titleFonts: record.format.titleFonts, entryFonts: record.format.entryFonts, contentsStyle: record.format.contentsStyle,
    }
    : record.format.pages?.[number] ?? blankPage;
}

function changePage(record: JournalRecord, number: number, patch: Partial<DiaryPage>): JournalRecord {
  const page = { ...pageAt(record, number), ...patch };
  if (number > 1 && !page.style && !record.format.pages?.[number] && (page.entry || page.title))
    page.style = defaultDiaryStyle;
  if (number === 1)
    return { entry: page.entry, format: {
      ...record.format, title: page.title || undefined, dated: page.dated, displayDate: page.displayDate,
      titleFonts: page.titleFonts, entryFonts: page.entryFonts, contentsStyle: page.contentsStyle,
    } };
  const pages = { ...record.format.pages };
  const customStyle = page.style && (page.style.font !== defaultDiaryStyle.font ||
    page.style.ink !== defaultDiaryStyle.ink || page.style.highlight !== defaultDiaryStyle.highlight);
  if (page.title || page.entry || page.dated || customStyle) pages[number] = page;
  else delete pages[number];
  return { ...record, format: { ...record.format, pages: Object.keys(pages).length ? pages : undefined } };
}

const hasWriting = (page?: DiaryPage) => !!(page?.title?.trim() || page?.entry?.trim());
function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value)
    .filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, v]) => [key, comparable(v)]));
  return value;
}
function comparablePage(page?: DiaryPage) {
  if (!page) return undefined;
  return comparable({ ...page, dated: page.dated || undefined,
    titleFonts: page.titleFonts?.length ? page.titleFonts : undefined,
    entryFonts: page.entryFonts?.length ? page.entryFonts : undefined,
    style: { ...defaultDiaryStyle, ...page.style } });
}
// New empty pages have no persisted identity, even after adding a date or
// selecting a font. Preserve existing pages untouched unless their content changes.
function journalChanges(value: JournalRecord, base: JournalRecord) {
  let record = value;
  const before = pagesIn(base);
  for (const [slot, page] of Object.entries(pagesIn(value))) {
    const number = Number(slot);
    if (!before[number] && !hasWriting(page)) {
      record = changePage(record, number, { ...blankPage, dated: undefined, displayDate: undefined,
        titleFonts: undefined, entryFonts: undefined, contentsStyle: undefined, style: undefined });
    }
  }
  const after = pagesIn(record);
  const changes = [...new Set([...Object.keys(before), ...Object.keys(after)])].map(Number)
    .filter(slot => JSON.stringify(comparablePage(before[slot])) !== JSON.stringify(comparablePage(after[slot])));
  return { record, changed: changes.length > 0, existing: changes.some(slot => !!before[slot]) };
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
type JournalProps = { onClose: () => void; initialDay?: string; openForReview?: boolean };

export function JournalBook(props: JournalProps) {
  const { profile, session, termsAccepted } = useAuth();
  const { canEnter } = useSubscription();
  return canEnter && session && termsAccepted && profile?.sub ? <JournalForAccount key={profile.sub + ":" + session.journalLogin} account={profile.sub} {...props} /> : null;
}

function JournalForAccount({ account, ...props }: JournalProps & { account: string }) {
  const journal = useEncryptedJournal(account);
  const [unlockAttempt, setUnlockAttempt] = useState(false);
  const animating = journal.ready && unlockAttempt;
  useEffect(() => {
    if (!animating) return;
    const timer = setTimeout(() => setUnlockAttempt(false), 770);
    return () => clearTimeout(timer);
  }, [animating]);
  if (!journal.ready || animating) return <JournalCover journal={journal} onClose={props.onClose}
    onUnlockAttempt={() => setUnlockAttempt(true)} onUnlockFailed={() => setUnlockAttempt(false)} animating={animating} />;
  return <JournalWorkspace {...props} journal={journal} />;
}

function JournalWorkspace({ onClose, initialDay, openForReview = false, journal }: JournalProps & {
  journal: ReturnType<typeof useEncryptedJournal>;
}) {
  const { name, theme, styles: g } = useAppTheme();
  const testing = useDevShortcut(true, true);
  const data = journal.data;
  const today = useToday();
  const firstDay = initialDay ?? today;
  const [{ day, number }, setAddress] = useState<PageAddress>({
    day: firstDay, number: openForReview ? 1 : 0,
  });
  const [activePage, setActivePage] = useState(1);
  const [editing, setEditing] = useState<{ page: number; field: JournalTextField }>();
  const settingsButton = useRef<ComponentRef<typeof Pressable>>(null);
  const selection = useRef<JournalSelection | undefined>(undefined);
  const [confirmation, setConfirmation] = useState<{ page: number; type: "delete" | "discard" }>();
  const [resumeEditing, setResumeEditing] = useState<{ page: number; field: JournalTextField; revision: number }>();
  const [typingStyle, setTypingStyle] = useState<Partial<DiaryFormatting>>({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [inputError, setInputError] = useState("");
  const pendingExit = useRef<JournalDestination | undefined>(undefined);
  const [afterEdit, setAfterEdit] = useState<{ destination: Exclude<JournalDestination, "contents"> }>();
  const [settingsAnchor, setSettingsAnchor] = useState<AnchorRect | null>(null);
  const navigating = useRef(false);
  const saving = useRef<Promise<void> | undefined>(undefined);
  const history = useRef<{ undo: JournalRecord[]; redo: JournalRecord[] }>({ undo: [], redo: [] });
  const window = useWindowDimensions();
  const [viewport, setViewport] = useState({ width: window.width, height: window.height });
  const savedRecord: JournalRecord = {
    entry: data.diary?.[day] ?? "",
    format: data.diaryStyles?.[day] ?? defaultDiaryStyle,
  };
  const draft = useRecordDraft("diary:" + day, savedRecord, journal.loaded && !journal.unreadable, undefined, journal.draft(day));
  const format = draft.value.format;
  const front = number === 0;
  const future = day > today;
  const editable = journal.ready && !busy && draft.ready && !future && !front;
  const paperWidth = journalPaperWidth(viewport.width, viewport.height);
  const compact = journalIsCompact(viewport.width);

  const { fontScale } = window;
  const [contentsPage, setContentsPage] = useState(0);
  const [contentsQuery, setContentsQuery] = useState("");
  const [securityAnchor, setSecurityAnchor] = useState<AnchorRect | null>(null);
  const securityButton = useRef<ComponentRef<typeof Pressable>>(null);
  const showSecurity = () => securityButton.current?.measureInWindow((x, y, width, height) =>
    setSecurityAnchor({ x, y, width, height }));
  const rowsPerSheet = contentsSlots(paperWidth / bookRatio, fontScale);
  // The book images include transparent margins around the cover.
  const coverLeft = paperWidth * bookLeftInset(name);
  const coverTop = paperWidth * (compact ? 2 : 1) / bookRatio * bookTopInset(name);
  const contentsEntries = useMemo(() => contentsFor(data), [data]);
  const todaysAddress = useRef<{ day: string; address: PageAddress } | undefined>(undefined);
  const positions = useMemo(() => new Map(contentsEntries.map(entry => [entry.bookNumber ?? entry.number, entry])), [contentsEntries]);
  const addressFor = (slot: number): PageAddress => positions.get(slot) ?? { day: today, number: slot };
  const openToday = (play: PlayTurn, direction = 1) => {
    if (todaysAddress.current?.day !== today) {
      todaysAddress.current = { day: today, address: addressFor(Math.min(journalLimits.lastPage, nextJournalPage(contentsEntries))) };
    }
    showPage(todaysAddress.current.address, play, direction);
  };
  const contents = useMemo(() => filterContents(contentsEntries, contentsQuery), [contentsEntries, contentsQuery]);
  const perSpread = rowsPerSheet * 2;
  const spreads = Math.max(1, Math.ceil(contents.length / perSpread));
  const indexPage = Math.min(contentsPage, spreads - 1);
  const visibleContents = contents.slice(indexPage * perSpread, (indexPage + 1) * perSpread);
  const persist = async () => {
    while (saving.current) await saving.current;
    const pending = draft.pendingCommit();
    if (!pending || future) return;
    const { value, base, guard } = pending;
    const { record, changed } = journalChanges(value, base);
    if (!changed) { await draft.reset(); setSaveError(""); return; }
    const transaction = (async () => {
      await journal.save(day, record, base, guard);
      draft.markSaved(record, value);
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
    setSaveError(error instanceof DraftResetError || (error instanceof Error && error.message.startsWith("This journal page changed"))
      ? error.message : "Your page could not be saved. Try again.");
  };

  const navigate = async (action: () => void | Promise<void>, save = false) => {
    if (navigating.current) return;
    navigating.current = true;
    setBusy(true);
    try {
      if (save) await persist();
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
  const endEditing = () => {
    setEditing(undefined);
    setResumeEditing(undefined);
    history.current = { undo: [], redo: [] };
    selection.current = undefined;
    setTypingStyle({});
    Keyboard.dismiss();
  };

  const discard = () => {
    const pending = draft.pendingCommit();
    if (pending && journalChanges(pending.value, pending.base).changed) {
      setConfirmation({ page: editing?.page ?? (front ? 0 : activePage), type: "discard" });
      return;
    }
    void navigate(async () => {
      await draft.reset();
      finishEditing();
      setSaveError("");
    });
  };
  const toContents = () => {
    setAddress({ day, number: 0 });
    setContentsPage(0);
    setContentsQuery("");
  };
  const finishEditing = () => {
    endEditing();
    const destination = pendingExit.current;
    pendingExit.current = undefined;
    if (destination === "contents") toContents();
    else if (destination) setAfterEdit({ destination });
  };
  const showPage = (target: PageAddress, play: PlayTurn, direction: number, turns?: number) => {
    if (target.number > journalLimits.lastPage) return;
    void navigate(async () => {
      await play(direction, turns);
      setActivePage(target.number || 1);
      setEditing(undefined);
      setResumeEditing(undefined);
      selection.current = undefined;
      setTypingStyle({});
      const firstOnSpread = target.number > 0 ? 2 * Math.ceil(target.number / 2) - 1 : 0;
      setAddress({ day: target.day, number: firstOnSpread });
      if (firstOnSpread === 0) {
        setContentsPage(0);
        setContentsQuery("");
      }
    });
  };

  const updateRecord = (change: (previous: JournalRecord) => JournalRecord) => {
    if (navigating.current) return;
    const previous = draft.pendingCommit()?.value ?? draft.value;
    const next = change(previous);
    if (JSON.stringify(next.format.pages ?? {}).length > journalLimits.extraJsonLength) {
      setInputError("This date’s extra pages are full. Shorten an entry to make more room.");
      return;
    }
    if (JSON.stringify(comparable(previous)) === JSON.stringify(comparable(next))) return;
    if (Platform.OS === "web") {
      history.current.undo = [...history.current.undo.slice(-79), previous];
      history.current.redo = [];
    }
    setInputError("");
    draft.setValue(next);
  };
  const undoRedo = (redo: boolean) => {
    if (busy || confirmation || !editing) return;
    const source = redo ? history.current.redo : history.current.undo;
    const target = redo ? history.current.undo : history.current.redo;
    const previous = source.pop();
    if (!previous) return;
    target.push(draft.pendingCommit()?.value ?? draft.value);
    draft.setValue(previous);
  };
  const updatePage = (pageNumber: number, patch: Partial<DiaryPage>) =>
    updateRecord(previous => changePage(previous, pageNumber, patch));

  const applyFormatting = (value: DiaryFormatting, slot: keyof DiaryFormatting) => {
    const range = selection.current;
    if (range?.page === activePage) {
      setResumeEditing(previous => ({ page: range.page, field: range.field, revision: (previous?.revision ?? 0) + 1 }));
    }
    if (range?.page === activePage && range.end > range.start) {
      const current = draft.pendingCommit()?.value ?? draft.value;
      const page = pageAt(current, activePage);
      const field = range.field === "title" ? "titleFonts" : "entryFonts";
      const end = Math.min(range.end, page[range.field].length);
      if (end > range.start) {
        const runs = styleJournalRange(page[field] ?? [], range.start, end, { [slot]: value[slot] });
        if (runs.length > maxJournalRuns) {
          setInputError("This field has reached its formatting limit.");
          return;
        }
        updatePage(activePage, { [field]: runs });
        return;
      }
    }
    setTypingStyle(style => ({ ...style, [slot]: value[slot] }));
  };

  const changeText = (pageNumber: number, field: JournalTextField, value: string) =>
    updateRecord(previous => {
      const page = pageAt(previous, pageNumber);
      const markField = field === "title" ? "titleFonts" : "entryFonts";
      const range = selection.current;
      const edit = changedJournalRange(page[field], value, range?.page === pageNumber && range.field === field ? range : undefined);
      const existing = page[markField] ?? [];
      const adjusted = adjustJournalFonts(existing, page[field], value, edit);
      const adjacent = existing.find(run => run.start < edit.start && run.end >= edit.start);
      const { start: _start, end: _end, ...inherited } = adjacent ?? {};
      const next = value !== page[field]
        ? styleJournalRange(adjusted, edit.start, edit.newEnd, { ...inherited, ...typingStyle })
        : adjusted;
      return changePage(previous, pageNumber, {
        [field]: value, [markField]: next.length > maxJournalRuns ? adjusted : next,
      });
    });

  const toggleBullets = () => {
    if (!editing || editing.field !== "entry") return;
    const page = pageAt(draft.pendingCommit()?.value ?? draft.value, editing.page);
    const range = selection.current?.page === editing.page && selection.current.field === "entry" ? selection.current : undefined;
    const start = range?.start ?? page.entry.length;
    const from = start > 0 ? page.entry.lastIndexOf("\n", start - 1) + 1 : 0;
    const newline = page.entry.indexOf("\n", range?.end ?? page.entry.length);
    const through = newline === -1 ? page.entry.length : newline;
    const lines = page.entry.slice(from, through).split("\n");
    const remove = lines.every(line => line.startsWith("• "));
    const next = lines.map(line => remove ? line.slice(2) : line.startsWith("• ") ? line : "• " + line).join("\n");
    changeText(editing.page, "entry", page.entry.slice(0, from) + next + page.entry.slice(through));
  };

  const confirm = () => {
    if (!confirmation || busy) return;
    setConfirmation(undefined);
    if (confirmation.type === "discard") {
      void navigate(async () => {
        await draft.reset();
        finishEditing();
        setSaveError("");
      });
      return;
    }
    updatePage(confirmation.page, {
      ...blankPage, dated: undefined, displayDate: undefined, titleFonts: undefined, entryFonts: undefined,
      contentsStyle: undefined, style: undefined,
    });
    void navigate(endEditing, true);
  };

  const cancelConfirmation = () => {
    setConfirmation(undefined);
    pendingExit.current = undefined;
  };

  const beginEditing = (pageNumber: number, field: JournalTextField, addDate = false) => {
    history.current = { undo: [], redo: [] };
    setActivePage(pageNumber);
    setTypingStyle({});
    selection.current = undefined;
    setEditing({ page: pageNumber, field });
    if (addDate) updatePage(pageNumber, { dated: true });
  };
  const performDestination = (destination: JournalDestination) => {
    if (destination === "close") onClose();
    else if (destination === "contents") void navigate(toContents);
    else if (destination === "lock" || destination === "change") void navigate(() => journal.lock(destination === "change"));
    else if (destination.kind === "turn") showPage(destination.target, destination.play, destination.direction);
    else beginEditing(destination.page, destination.field, destination.addDate);
  };
  const requestExit = (destination: JournalDestination) => {
    if (busy || confirmation || navigating.current) return;
    const pending = draft.pendingCommit();
    if (!editing && !pending) { performDestination(destination); return; }
    const changes = pending && journalChanges(pending.value, pending.base);
    pendingExit.current = destination;
    if (!changes?.changed) {
      void navigate(async () => {
        if (pending) await draft.reset();
        finishEditing();
      });
      return;
    }
    setConfirmation({ page: editing?.page ?? (front ? 0 : activePage), type: "discard" });
  };
  const closeJournal = () => requestExit("close");
  // Both the browser's history and Android's hardware Back use the same guard.
  const blockNavigation = !!editing || !!draft.pendingCommit() || (busy && !afterEdit);
  useBrowserBackGuard(blockNavigation, () => requestExit("close"));
  usePreventRemove(blockNavigation, () => requestExit("close"));
  const completeAfterSave = useEffectEvent(() => {
    const destination = afterEdit?.destination;
    setAfterEdit(undefined);
    if (destination) performDestination(destination);
  });
  useEffect(() => {
    if (!afterEdit || blockNavigation || busy) return;
    const frame = requestAnimationFrame(() => completeAfterSave());
    return () => cancelAnimationFrame(frame);
  }, [afterEdit, blockNavigation, busy]);

  const activatePage = (pageNumber: number, field: JournalTextField) => {
    if (editing && editing.page !== pageNumber) requestExit({ kind: "activate", page: pageNumber, field });
    else if (editing?.page === pageNumber) setEditing({ page: pageNumber, field });
    else beginEditing(pageNumber, field);
  };

  const writingPage = (pageNumber: number, right: boolean) =>
    <JournalPage key={day + ":" + pageNumber} number={pageNumber} displayNumber={format.bookPages?.[pageNumber]?.number ?? savedRecord.format.bookPages?.[pageNumber]?.number ?? pageNumber} right={right}
      date={dateLabel(pageAt(draft.value, pageNumber).displayDate ?? day, true)} page={pageAt(draft.value, pageNumber)}
      formatting={formatFor(format, pageNumber)} canEdit={editable && (!editing || editing.page === pageNumber) && (!confirmation || confirmation.page === pageNumber)} editing={editing?.page === pageNumber}
      focusField={editing?.page === pageNumber ? editing.field : undefined}
      resumeEditing={resumeEditing?.page === pageNumber ? resumeEditing : undefined}
      onActivate={field => activatePage(pageNumber, field)}
      canAttemptEdit={editable && !confirmation}
      onUndoRedo={undoRedo}
      onDelete={() => setConfirmation({ page: pageNumber, type: "delete" })}
      confirmation={confirmation?.page === pageNumber ? confirmation.type : undefined}
      onChange={(field, value) => changeText(pageNumber, field, value)}
      onDate={() => {
        if (editing && editing.page !== pageNumber) { requestExit({ kind: "activate", page: pageNumber, field: "title", addDate: true }); return; }
        if (editing?.page === pageNumber) updatePage(pageNumber, { dated: true });
        else beginEditing(pageNumber, "title", true);
      }}
      onChangeDate={choice => updatePage(pageNumber, choice === "today"
        ? { dated: true, displayDate: today } : { dated: undefined, displayDate: undefined })}
      onSelection={value => { selection.current = value; }}
    />;

  return (
    <View {...testing.tapProps} onLayout={({ nativeEvent: { layout: { width, height } } }) =>
      setViewport(current => current.width === width && current.height === height ? current : { width, height })}
      style={g.screen}>
      {name !== "grace" && <FaithBackdrop />}
      <JournalInputStyles />
      {confirmation && <DecisionDialog title={confirmation.type === "delete" ? "Delete this entry?" : "Discard changes?"}
        busy={busy} onCancel={cancelConfirmation} onConfirm={confirm}
        confirmLabel={confirmation.type === "delete" ? "Delete entry" : "Discard changes"} />}
      <SafeAreaView style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View {...testing.tapProps} style={[spread.surface, { maxWidth: paperWidth + 24 }]} >
            <JournalHeader width={paperWidth} inset={coverLeft} onClose={closeJournal} busy={busy} />
            <ScrollView {...testing.tapProps} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={[spread.screenContent, { paddingTop: journalTopGap(viewport.height) }]}>
              {journal.rememberFailed && <Text style={g.caption}>This device couldn’t save your key. Unlock again next time.</Text>}
              {journal.syncPending && <Text style={g.caption}>Saved on this device. Sync pending.</Text>}
              {journal.unreadable && <Text accessibilityRole="alert" style={g.errorText}>
                A journal page could not be unlocked. Your encrypted pages are kept.
              </Text>}
              {journal.conflicts.length > 0 && <JournalConflict journal={journal} />}
              {future && !front && <Text style={g.caption}>Future dates are read-only.</Text>}
              {front && journal.contentsOffline && <Text style={g.caption}>Couldn’t sync saved journal contents. Your local pages are available.</Text>}
              {front && journal.contentsLoading && <Text accessibilityLiveRegion="polite" style={g.caption}>Loading saved journal contents…</Text>}
              {!front && number + 1 >= journalLimits.lastPage && <Text style={g.caption}>Final spread · 1,000 pages</Text>}
              {!!(saveError || inputError || draft.error) && <View style={[spread.saveMessage, { borderWidth: 1,
                borderColor: theme.colors.danger, borderRadius: theme.radius.sm, padding: theme.spacing.sm }]}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.xs }}>
                  <SymbolView name={{ ios: "exclamationmark.triangle", android: "warning", web: "warning" }} size={16} tintColor={theme.colors.danger} />
                  <Text accessibilityRole="alert" style={[g.errorText, { flex: 1 }]}>{saveError || inputError || draft.error}</Text>
                </View>
                {!!saveError && <Pressable accessibilityRole="button" disabled={busy} onPress={() => { void navigate(finishEditing, true); }}>
                  <Text style={g.label}>Retry</Text>
                </Pressable>}
              </View>}
              <View style={{ width: "100%", maxWidth: paperWidth }}>
                <View style={[spread.bookToolbar, { marginLeft: compact ? 4 : coverLeft, marginRight: 4, marginTop: 8, marginBottom: 0, minHeight: compact ? 92 : 50 }]}>
                  {!front && <JournalTools value={{ ...formatFor(format, activePage), ...typingStyle }} disabled={!editable || !!confirmation} compact={compact}
                    defaultSize={editing?.field === "title" ? 15 : 16} onBullets={toggleBullets} onChange={applyFormatting} />}
                  <View style={{ flexDirection: compact && !front ? "column-reverse" : "row", alignItems: "center", justifyContent: front ? "flex-start" : "space-between", alignSelf: "stretch", marginLeft: "auto", flexShrink: 0, gap: 4 }}>
                    {!front && <Pressable accessibilityRole="button" accessibilityLabel="Return to journal Contents"
                      disabled={busy} style={spread.glossaryButton} onPress={() => requestExit("contents")}>
                      <Svg width={28} height={28} viewBox="0 0 24 24" aria-hidden>
                        <Path d="M12 5v15M3 5.5c3-1.5 6-1.5 9 0 3-1.5 6-1.5 9 0V19c-3-1.5-6-1.5-9 0-3-1.5-6-1.5-9 0zM6 9h3m-3 3h3m6-3h3m-3 3h3" fill="none"
                          stroke={theme.colors.onBackground} strokeWidth={1.8} strokeLinecap="round" />
                      </Svg>
                    </Pressable>}
                    <Pressable ref={settingsButton} accessibilityRole="button" accessibilityLabel="Journal settings"
                      accessibilityState={{ expanded: !!settingsAnchor, disabled: busy }}
                      disabled={busy} style={spread.glossaryButton}
                      onPress={() => settingsButton.current?.measureInWindow((x, y, width, height) =>
                        setSettingsAnchor({ x, y, width, height }))}>
                      <SymbolView name={{ ios: "gearshape", android: "settings", web: "settings" }} size={25} tintColor={theme.colors.onBackground} />
                    </Pressable>
                  </View>
                </View>
                {settingsAnchor && <OptionPopover anchor={settingsAnchor} align="left" onClose={() => setSettingsAnchor(null)}>
                  <ActionButton variant="quiet" onPress={() => { setSettingsAnchor(null); requestExit("lock"); }} leading={<Svg width={15} height={15} viewBox="0 0 24 24" aria-hidden>
                    <Path d="M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3" stroke={theme.colors.text} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
                  </Svg>}>Lock journal</ActionButton>
                  <ActionButton variant="quiet" onPress={() => { setSettingsAnchor(null); requestExit("change"); }}>Change password &amp; recovery</ActionButton>
                </OptionPopover>}
                {/* Reserve the action strip in both read and edit modes so the paper
                    stays at the same vertical position when its buttons appear. */}
                {!front && <View style={{ height: 44, marginBottom: -Math.min(coverTop, 32), zIndex: 1 }}>
                  {editing && <JournalPageEditActions
                    disabled={!editable || !!confirmation} inset={compact ? 8 : coverLeft + 8}
                    onSave={() => { void navigate(finishEditing, true); }} onDiscard={discard} />}
                </View>}
                <JournalSpread key={name + ":" + day + ":" + number + ":" + indexPage} themeName={name}
                  compact={compact} panEnabled={!editing && !confirmation && !busy}
                  focusedSide={!front && activePage === number + 1 ? 1 : 0}
                  onFocusSide={side => { if (!front) setActivePage(number + side); }}
                  canGoBack={!confirmation && !busy && draft.ready && (front ? indexPage > 0 : true)}
                  canGoNext={!confirmation && !busy && draft.ready && (front || (!future && number + 1 < journalLimits.lastPage))}
                  onTurn={(direction, play) => {
                    if (!front && direction > 0 && number + 1 >= journalLimits.lastPage) return;
                    if (front && direction > 0 && indexPage + 1 >= spreads) {
                      showPage(addressFor(1), play, direction);
                    } else if (front) {
                      void navigate(async () => {
                        await play(direction);
                        setContentsPage(indexPage + direction);
                      });
                    } else {
                      requestExit({ kind: "turn", target: direction < 0 && number <= 2 ? { day, number: 0 } : addressFor(number + (direction < 0 && compact ? -1 : direction * 2)), play, direction });
                    }
                  }}
                >
                  {play => front ? <JournalContents items={visibleContents} rowsPerSheet={rowsPerSheet}
                    query={contentsQuery}
                    disabled={busy || !draft.ready}
                    onSearch={query => { setContentsQuery(query); setContentsPage(0); }}
                    onToday={() => openToday(play)}
                    onChoose={item => {
                      const position = contentsEntries.indexOf(item);
                      showPage(item, play, 1, Math.max(1, Math.ceil((position + 1) / 2) + indexPage));
                    }} /> : <>{writingPage(number, false)}{writingPage(number + 1, true)}</>}
                </JournalSpread>
                {front && <JournalContentsPagination page={indexPage} count={spreads} disabled={busy} onPage={setContentsPage} />}
              </View>
              {testing.open && <JournalTesting journal={journal} onClose={testing.close} />}
            </ScrollView>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 12, paddingVertical: 4 }}>
                <Text style={[g.caption, { flexShrink: 1, textAlign: "center", fontStyle: "italic" }]}>Your journal is encrypted and password-protected. Please don’t store security credentials inside</Text>
                <Pressable ref={securityButton} accessibilityRole="button" accessibilityLabel="About journal security"
                  accessibilityState={{ expanded: !!securityAnchor }} onHoverIn={Platform.OS === "web" ? showSecurity : undefined}
                  onPress={showSecurity} hitSlop={8} style={{ minWidth: 24, minHeight: 32, justifyContent: "center", alignItems: "center" }}>
                  <Text style={g.label}>ⓘ</Text>
                </Pressable>
              </View>
              {securityAnchor && <OptionPopover anchor={securityAnchor} align="left" onClose={() => setSecurityAnchor(null)}>
                <Text style={g.body}>Your journal is designed for private writing. Its contents are encrypted, and your journal password helps protect access to your entries. Keep account passwords, recovery codes and other sign-in secrets in a password manager.</Text>
              </OptionPopover>}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

function formatFor(format: DiaryStyle, page: number) {
  if (page === 1) return format;
  const existing = format.pages?.[page];
  return existing ? existing.style ?? { ...format, font: defaultDiaryStyle.font } : defaultDiaryStyle;
}

function JournalConflict({ journal }: { journal: ReturnType<typeof useEncryptedJournal> }) {
  const { styles: g } = useAppTheme();
  const [comparison, setComparison] = useState<{
    name: string; local: DiaryPage | null; remote: DiaryPage | null;
  }>();
  const [error, setError] = useState("");
  const conflict = journal.conflicts[0];
  const name = conflict.operation.key;
  const choose = (choice: "local" | "remote") => {
    setError("");
    void journal.resolve(name, choice).then(() => setComparison(undefined))
      .catch(() => setError("Could not resolve this page. Both versions are kept."));
  };
  return <View style={g.card}>
    <Text style={g.label}>A journal page changed on two devices.</Text>
    {comparison?.name === name ? <>
      <Text style={g.caption}>Your device</Text>
      <Text style={g.body}>{comparison.local?.title} {comparison.local?.entry ?? "Page deleted"}</Text>
      <Text style={g.caption}>Saved version</Text>
      <Text style={g.body}>{comparison.remote?.title} {comparison.remote?.entry ?? "Page deleted"}</Text>
      <ActionButton onPress={() => choose("local")}>Keep my version</ActionButton>
      <ActionButton variant="quiet" onPress={() => choose("remote")}>Keep saved version</ActionButton>
    </> : <ActionButton variant="quiet" onPress={() => {
      void Promise.all([
        journal.readConflict(name, conflict.operation.value),
        journal.readConflict(name, conflict.remote.value),
      ]).then(([local, remote]) => setComparison({ name, local, remote }))
        .catch(() => setError("Could not unlock both versions."));
    }}>Compare versions</ActionButton>}
    {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
  </View>;
}

const spread = StyleSheet.create({
  surface: { flex: 1, alignSelf: "center", width: "100%", overflow: "hidden" },
  bookToolbar: { zIndex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4, marginBottom: 6 },
  glossaryButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  screenContent: { alignItems: "center", paddingHorizontal: 3, paddingTop: 14, paddingBottom: 16 },
  saveMessage: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingBottom: 6 },
});
