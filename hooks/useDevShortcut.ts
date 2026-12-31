import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, type GestureResponderEvent } from "react-native";
import { useIsFocused } from "expo-router";
import { canUseDevShortcuts } from "@/src/services/developmentAccess";

const interval = 1500;
const tapDistance = 12;

export function useDevShortcut(enabled = true, allowInstalledDevBillingPreview = false) {
  const focused = useIsFocused();
  const allowed = enabled && focused && canUseDevShortcuts(allowInstalledDevBillingPreview);
  const [open, setOpen] = useState(false);
  const presses = useRef({ count: 0, last: 0 });
  const touch = useRef<{ id: number; x: number; y: number; time: number } | null>(null);
  const activate = useCallback(() => {
    const now = Date.now();
    const next = now - presses.current.last > interval ? 1 : presses.current.count + 1;
    presses.current = { count: next === 3 ? 0 : next, last: now };
    if (next === 3) setOpen(value => !value);
  }, []);

  useEffect(() => {
    presses.current = { count: 0, last: 0 };
    touch.current = null;
    if (!allowed) {
      setOpen(false);
      return;
    }
    if (Platform.OS !== "web") return;
    const shortcut = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey || event.repeat ||
        (event.code !== "Space" && event.key !== " ")) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable=true]")) return;
      event.preventDefault();
      activate();
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [activate, allowed]);

  const onTouchStart = (event: GestureResponderEvent) => {
    if (event.target !== event.currentTarget || event.nativeEvent.touches.length !== 1) return;
    const { identifier, pageX, pageY, timestamp } = event.nativeEvent;
    touch.current = { id: identifier, x: pageX, y: pageY, time: timestamp };
  };
  const onTouchEnd = (event: GestureResponderEvent) => {
    if (event.target !== event.currentTarget) return;
    const start = touch.current;
    touch.current = null;
    const { identifier, pageX, pageY, timestamp } = event.nativeEvent;
    if (start && identifier === start.id && timestamp - start.time < 500 &&
        Math.hypot(start.x - pageX, start.y - pageY) < tapDistance) activate();
    else presses.current.count = 0;
  };

  return {
    open: allowed && open,
    close: () => setOpen(false),
    tapProps: allowed && Platform.OS !== "web" ? {
      onTouchStart,
      onTouchEnd,
      onTouchCancel: () => { touch.current = null; presses.current.count = 0; },
    } : {},
  };
}
