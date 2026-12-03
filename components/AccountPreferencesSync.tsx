import { useEffect } from "react";
import { useSync, visible } from "@/src/providers/SyncProvider";
import { useAppTheme } from "./ThemeProvider";
import { themes, type ThemeName } from "@/constants/Theme";
export function AccountPreferencesSync() {
  const { store, write } = useSync(),
    { applyTheme, registerThemeWriter } = useAppTheme();
  const remote = store ? visible(store, "theme")?.name : undefined;
  useEffect(() => {
    if (typeof remote === "string" && remote in themes)
      applyTheme(remote as ThemeName);
  }, [remote, applyTheme]);
  useEffect(() => {
    registerThemeWriter(store ? (name) => write({ theme: { name } }) : null);
    return () => registerThemeWriter(null);
  }, [store, write, registerThemeWriter]);
  return null;
}
