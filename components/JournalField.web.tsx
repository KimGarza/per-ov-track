import { useAppTheme } from "./ThemeProvider";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, type CSSProperties } from "react";
import { StyleSheet } from "react-native";
import type { JournalFieldProps } from "./JournalField.types";
import { letteringStyle } from "./JournalLettering";

export const journalPlaceholderInk = "#8B6559";

type OffsetRange = { start: number; end: number };

function readSelection(editor: HTMLElement): OffsetRange | undefined {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return;
  const prefix = document.createRange();
  prefix.selectNodeContents(editor);
  prefix.setEnd(range.startContainer, range.startOffset);
  const start = prefix.toString().length;
  return { start, end: start + range.toString().length };
}

function locateOffset(editor: HTMLElement, offset: number): [Node, number] {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const length = node.textContent?.length ?? 0;
    if (offset <= length) return [node, Math.max(0, offset)];
    offset -= length;
  }
  return [editor, editor.childNodes.length];
}

function writeSelection(editor: HTMLElement, { start, end }: OffsetRange) {
  const range = document.createRange();
  range.setStart(...locateOffset(editor, start));
  range.setEnd(...locateOffset(editor, end));
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export function JournalField({
  label, value, formatting, runs, editable, autoFocus, resumeEditing, multiline, maxLength, placeholder, style, onChange, onSelection, onUndoRedo,
}: JournalFieldProps) {
  const { theme } = useAppTheme();
  const node = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const lastSelection = useRef<OffsetRange | undefined>(undefined);
  const metrics = StyleSheet.flatten(style);
  const { font, ink, highlight, bold, italic, underline, size } = formatting;
  const base = letteringStyle(formatting);

  useLayoutEffect(() => {
    if (autoFocus) node.current?.focus();
  }, [autoFocus]);

  useLayoutEffect(() => {
    if (!resumeEditing) return;
    const frame = requestAnimationFrame(() => {
      const editor = node.current;
      const selection = lastSelection.current;
      editor?.focus();
      if (editor && selection) writeSelection(editor, selection);
    });
    return () => cancelAnimationFrame(frame);
  }, [resumeEditing]);

  useLayoutEffect(() => {
    const editor = node.current;
    if (!editor || composing.current) return;
    const focused = document.activeElement === editor;
    const selection = focused ? lastSelection.current ?? readSelection(editor) : undefined;
    const content = document.createDocumentFragment();
    const defaultPaint = letteringStyle({ font, ink, highlight, bold, italic, underline, size });
    const append = (text: string, paint = defaultPaint) => {
      if (!text) return;
      const span = document.createElement("span");
      Object.assign(span.style, { ...paint, fontSize: paint.fontSize === undefined ? "" : paint.fontSize + "px" });
      span.textContent = text;
      content.append(span);
    };
    let position = 0;
    for (const { start, end, ...mark } of runs ?? []) {
      append(value.slice(position, start));
      append(value.slice(start, end), letteringStyle({ font, ink, highlight, bold, italic, underline, size, ...mark }));
      position = end;
    }
    append(value.slice(position));
    editor.replaceChildren(content);
    if (selection) writeSelection(editor, selection);
    // Keep the actual editor DOM stable between edits, including during IME composition.
  }, [value, runs, font, ink, highlight, bold, italic, underline, size]);

  const publishSelection = useEffectEvent(() => {
    const editor = node.current;
    if (!editor || document.activeElement !== editor || composing.current) return;
    const range = readSelection(editor);
    if (range) {
      lastSelection.current = range;
      onSelection(range.start, range.end);
    }
  });
  useEffect(() => {
    const changed = () => publishSelection();
    document.addEventListener("selectionchange", changed);
    return () => document.removeEventListener("selectionchange", changed);
  }, []);

  const handleBeforeInput = useEffectEvent((event: InputEvent) => {
    if (event.inputType === "deleteByDrag" || event.inputType === "insertFromDrop") {
      event.preventDefault();
      return;
    }
    if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
      event.preventDefault();
      onUndoRedo?.(event.inputType === "historyRedo");
      return;
    }
    const editor = node.current;
    const range = editor && readSelection(editor);
    if (range) onSelection(range.start, range.end);
  });
  useEffect(() => {
    const editor = node.current;
    if (!editor) return;
    const beforeInput = (event: InputEvent) => handleBeforeInput(event);
    editor.addEventListener("beforeinput", beforeInput);
    return () => editor.removeEventListener("beforeinput", beforeInput);
  }, []);

  const replaceSelection = (text: string) => {
    const editor = node.current;
    if (!editor) return;
    const range = readSelection(editor);
    if (!range) return;
    const input = (multiline ? text.replace(/\r\n?/g, "\n") : text.replace(/[\r\n]+/g, " "))
      .slice(0, maxLength - value.length + range.end - range.start);
    const next = value.slice(0, range.start) + input + value.slice(range.end);
    if (next === value) return;
    onSelection(range.start, range.end);
    lastSelection.current = { start: range.start + input.length, end: range.start + input.length };
    onChange(next);
  };

  const publishInput = () => {
    const editor = node.current;
    if (!editor || composing.current) return;
    const next = (editor.textContent ?? "").slice(0, maxLength);
    lastSelection.current = readSelection(editor);
    if (next !== value) onChange(next);
    else if ((editor.textContent ?? "").length > maxLength) {
      editor.textContent = next;
      writeSelection(editor, { start: next.length, end: next.length });
    }
  };

  return <div ref={node} role="textbox" aria-label={label} aria-multiline={!!multiline}
    aria-readonly={!editable} contentEditable={editable ? "plaintext-only" : false}
    data-placeholder={placeholder} data-testid="journal-paper-input"

    onDragStart={event => event.preventDefault()}
    onDragOver={event => event.preventDefault()}
    onDrop={event => event.preventDefault()}
    onInput={publishInput}
    onCompositionStart={() => { composing.current = true; }}
    onCompositionEnd={() => { composing.current = false; publishInput(); }}
    onPaste={event => {
      event.preventDefault();
      replaceSelection(event.clipboardData.getData("text/plain"));
    }}
    onKeyDown={event => {
      if (composing.current) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
        event.preventDefault();
        onUndoRedo?.(key === "y" || event.shiftKey);
        return;
      }
      if (event.key !== "Enter") return;
      event.preventDefault();
      if (multiline) replaceSelection("\n");
    }}
    style={{
      ...(metrics as CSSProperties), fontFamily: base.fontFamily, color: base.color, caretColor: theme.colors.primaryAction,
      whiteSpace: multiline ? "pre-wrap" : "pre", overflowWrap: "anywhere",
      overflow: multiline ? "auto" : "hidden", minWidth: 0,
    }} />;
}
