import { useCallback, useRef } from "react";
import { Modal, type ModalProps } from "react-native";
import { NativeOverlayContext, useOverlayHistory } from "@/hooks/useOverlayHistory";

// Native Modal already handles Android Back. On web, give each visible
// overlay a browser history entry and route Back through the same close guard.
export function HistoryModal({ historyDepth, retainHistoryWhenHidden, ...props }: ModalProps & { historyDepth?: number; retainHistoryWhenHidden?: boolean }) {
  useOverlayHistory(props.visible === false && !retainHistoryWhenHidden ? 0 : historyDepth ?? 1, () => {
    props.onRequestClose?.({} as Parameters<NonNullable<ModalProps["onRequestClose"]>>[0]);
  });
  const nested = useRef(new Set<() => void>());
  const register = useCallback((close: () => void) => {
    nested.current.add(close);
    return () => { nested.current.delete(close); };
  }, []);
  return <Modal {...props} onRequestClose={event => {
    const last = [...nested.current].at(-1);
    if (last) last();
    else props.onRequestClose?.(event);
  }}><NativeOverlayContext.Provider value={register}>{props.children}</NativeOverlayContext.Provider></Modal>;
}
