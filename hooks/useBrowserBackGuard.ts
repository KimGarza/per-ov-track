import { useEffect, useEffectEvent } from "react";
import { Platform } from "react-native";

// A browser changes its URL before React Navigation can reject a pop.
// Restore the current route entry before Expo processes a blocked Back.
export function useBrowserBackGuard(blocked: boolean, onBlocked: () => void) {
  const callback = useEffectEvent(onBlocked);
  useEffect(() => {
    if (!blocked || Platform.OS !== "web" || typeof window === "undefined") return;
    const url = window.location.href;
    const state = window.history.state;
    const listener = (event: PopStateEvent) => {
      if (window.history.state?.id === state?.id && window.location.href === url) return;
      event.stopImmediatePropagation();
      window.history.pushState(state, "", url);
      callback();
    };
    window.addEventListener("popstate", listener, true);
    return () => window.removeEventListener("popstate", listener, true);
  }, [blocked]);
}
