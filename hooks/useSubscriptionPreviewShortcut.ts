import { useEffect, useState } from "react";
import { canTrySubscriptionPreview } from "@/src/services/developmentAccess";

/** Only an explicit three-press chord can enable the dev purchase controls. */
export function useSubscriptionPreviewShortcut(sessionKey: string | undefined, enabled = true) {
  const [armedFor, setArmedFor] = useState<string>();
  useEffect(() => {
    if (!sessionKey || !enabled || !canTrySubscriptionPreview()) return;
    let count = 0, previous = 0;
    const shortcut = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey || event.repeat ||
        (event.code !== "Space" && event.key !== " ")) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable=true]")) return;
      event.preventDefault();
      const now = performance.now();
      count = now - previous > 1500 ? 1 : count + 1;
      previous = now;
      if (count === 3) { setArmedFor(sessionKey); count = 0; }
    };
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [sessionKey, enabled]);
  return { armed: !!sessionKey && armedFor === sessionKey && enabled && canTrySubscriptionPreview(), clear: () => setArmedFor(undefined) };
}
