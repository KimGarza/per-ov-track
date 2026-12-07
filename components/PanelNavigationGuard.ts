import { createContext, useContext } from "react";

export const PanelNavigationGuard = createContext<(onBlocked: () => void) => () => void>(() => () => {});
export const usePanelNavigationGuard = () => useContext(PanelNavigationGuard);
