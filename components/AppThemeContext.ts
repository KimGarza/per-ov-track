import { createContext, useContext, type Dispatch, type SetStateAction } from "react";
import type { createGlobalStyles, Theme, ThemeName } from "@/constants/Theme";

type AppTheme = {
  name: ThemeName;
  setName: (name: ThemeName) => void;
  applyTheme: (name: string) => void;
  registerThemeWriter: (writer: ((name: ThemeName) => Promise<void>) | null) => void;
  themeError: string;
  theme: Theme;
  styles: ReturnType<typeof createGlobalStyles>;
  todayMarker: "circle" | "heart";
  setTodayMarker: Dispatch<SetStateAction<"circle" | "heart">>;
};

// Keep the context identity independent of palette and provider refreshes.
export const ThemeContext = createContext<AppTheme | null>(null);

export function useAppTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useAppTheme requires AppThemeProvider");
  return value;
}
