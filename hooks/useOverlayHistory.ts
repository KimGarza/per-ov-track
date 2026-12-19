import { createContext, useContext, useId, useLayoutEffect, useRef } from "react";
import { BackHandler, Platform } from "react-native";

// Expo Router owns URL history. Local overlays use same-URL history entries
// with the *same* router history ID, so Back closes the overlay rather than
// popping the authenticated route. Never put private form data in history.
export const NativeOverlayContext = createContext<((close: () => void) => () => void) | undefined>(undefined);

type Entry = { token: string; depth: number; routeId: unknown };
type Owner = { depth: number; onBack: () => void; entry?: Entry };
const owners = new Map<string, Owner>();
let current: Entry | undefined;
let programmatic = false;
let listening = false;
const marker = () => window.history.state?.crimsonOverlay as Entry | undefined;

function push(owner: Owner, token: string, depth: number) {
  const entry = { token, depth, routeId: window.history.state?.id };
  window.history.pushState({ ...window.history.state, crimsonOverlay: entry }, "", window.location.href);
  current = owner.entry = entry;
}

function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener("popstate", event => {
    const previous = current;
    const next = marker();
    current = next;
    if (programmatic && previous?.routeId === window.history.state?.id) {
      programmatic = false;
      event.stopImmediatePropagation();
      return;
    }
    programmatic = false;
    if (!previous || previous.routeId !== window.history.state?.id) return;
    const owner = owners.get(previous.token);
    if (!owner) return;
    if (next?.token === previous.token && next.depth >= previous.depth) return;
    event.stopImmediatePropagation();
    const target = next?.token === previous.token ? next.depth : 0;
    owner.entry = target ? next : undefined;
    owner.onBack();
    // The close callback may be guarded (e.g. a pending draft or busy
    // operation). Restore the history entry if the overlay remained open.
    requestAnimationFrame(() => {
      const live = owners.get(previous.token);
      if (!live || window.history.state?.id !== previous.routeId) return;
      const existing = marker()?.token === previous.token ? marker()!.depth : 0;
      for (let level = existing + 1; level <= live.depth; level++) push(live, previous.token, level);
    });
  }, true);
}

export function useOverlayHistory(depth: number, onBack: () => void, native = false) {
  const token = useId();
  const registerNativeOverlay = useContext(NativeOverlayContext);
  const callback = useRef(onBack);
  useLayoutEffect(() => { callback.current = onBack; }, [onBack]);
  useLayoutEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") {
      if (!native || !depth) return;
      if (registerNativeOverlay) return registerNativeOverlay(() => callback.current());
      const back = BackHandler.addEventListener("hardwareBackPress", () => { callback.current(); return true; });
      return () => back.remove();
    }
    listen();
    const id = token;
    const owner = owners.get(id) ?? { depth: 0, onBack: () => callback.current() };
    owners.set(id, owner);
    owner.depth = depth;
    const entry = marker();
    const level = entry?.token === id ? entry.depth : 0;
    if (depth > level && (!owner.entry || entry?.token === id)) {
      for (let n = level + 1; n <= depth; n++) push(owner, id, n);
    } else if (depth < level) {
      programmatic = true;
      current = entry;
      owner.entry = undefined;
      window.history.go(depth - level);
    }
    if (!depth) owner.entry = undefined;
  }, [depth, native, token, registerNativeOverlay]);
  useLayoutEffect(() => () => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const id = token;
    const entry = marker();
    owners.delete(id);
    if (entry?.token === id && !programmatic) {
      current = entry;
      programmatic = true;
      window.history.go(-entry.depth);
    }
  }, [token]);
}
