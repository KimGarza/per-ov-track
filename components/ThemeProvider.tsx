import { mixColor } from "@/utils/cycle";
import { reportError } from "@/src/services/diagnostics";
import {
  useMemo,
  useState,
  useEffect,
  useCallback,
  useRef,
  type PropsWithChildren,
} from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createGlobalStyles,
  entryMarkerTones,
  defaultThemeName,
  resolveThemeName,
  themes,
  type ThemeName,
} from "@/constants/Theme";
import { useAuth } from "@/src/providers/AuthProvider";
import { ThemeContext, useAppTheme } from "./AppThemeContext";

export { useAppTheme } from "./AppThemeContext";

function useThemeState() {
  const { session, profile, termsAccepted } = useAuth();
  const account = session && termsAccepted ? profile?.sub : undefined;
  const choice = useRef(0);
  const pending = useRef<{ account: string; revision: number } | undefined>(undefined);
  const persisted = useRef<{ account: string; name: ThemeName } | undefined>(undefined);
  const writer = useRef<((name: ThemeName) => Promise<void>) | null>(null);
  const [themeError, setThemeError] = useState("");
  const [todayMarker, setTodayMarker] = useState<"circle" | "heart">("circle");
  const [savedTheme, setSavedTheme] = useState<{
    account: string;
    name: ThemeName;
  } | null>(null);
  useEffect(() => {
    let active = true;
    const revision = choice.current;
    if (!account)
      return () => {
        active = false;
      };
    void AsyncStorage.getItem(`crimson-rhythm:theme:v1:${account}`)
      .then((saved) => {
        if (active && choice.current === revision) {
          const restored = { account, name: resolveThemeName(saved) };
          persisted.current = restored;
          setSavedTheme(restored);
        }
      })
      .catch((error) => reportError("theme-cache", error));
    return () => {
      active = false;
    };
  }, [account]);
  const applyTheme = useCallback(
    (value: string) => {
      if (!account) return;
      const remote = { account, name: resolveThemeName(value) };
      persisted.current = remote;
      if (pending.current?.account === account) return;
      choice.current++;
      setSavedTheme(remote);
    },
    [account],
  );
  const registerThemeWriter = useCallback(
    (next: ((name: ThemeName) => Promise<void>) | null) => {
      writer.current = next;
    },
    [],
  );
  const changeTheme = useCallback(
    (value: ThemeName) => {
      if (!account) return;
      if (!writer.current) {
        setThemeError("Your preferences are still loading. Please try again.");
        return;
      }
      const revision = ++choice.current;
      pending.current = { account, revision };
      setSavedTheme({ account, name: value });
      setThemeError("");
      void writer.current(value)
        .then(() => {
          if (pending.current?.revision === revision) {
            persisted.current = { account, name: value };
            pending.current = undefined;
          }
        })
        .catch(error => {
          reportError("theme-save", error);
          if (pending.current?.revision !== revision) return;
          pending.current = undefined;
          const previous = persisted.current?.account === account ? persisted.current.name : defaultThemeName;
          setSavedTheme({ account, name: previous });
          setThemeError("Your theme could not be saved. Your previous choice is kept.");
        });
    },
    [account],
  );

  const nameForSession =
    account && savedTheme?.account === account
      ? savedTheme.name
      : defaultThemeName;
  const theme = themes[nameForSession];
  const styles = useMemo(() => createGlobalStyles(theme), [theme]);
  return {
    name: nameForSession,
    setName: changeTheme,
    applyTheme,
    registerThemeWriter,
    themeError,
    theme,
    styles,
    todayMarker,
    setTodayMarker,
  };
}
export function AppThemeProvider({ children }: PropsWithChildren) {
  const value = useThemeState();
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}
export function EntryTone({
  tone,
  children,
}: PropsWithChildren<{ tone: "past" | "future" | null }>) {
  const parent = useAppTheme();
  const theme = useMemo(
    () =>
      tone
        ? {
            ...parent.theme,
            colors: {
              ...parent.theme.colors,
              ...entryMarkerTones[tone],
              surface: mixColor(
                parent.theme.colors.surface,
                tone === "past" ? parent.theme.colors.roseWash : parent.theme.colors.border,
                tone === "past" ? 0.3 : 0.22,
              ),
            },
          }
        : parent.theme,
    [parent.theme, tone],
  );
  const styles = useMemo(() => createGlobalStyles(theme), [theme]);
  return (
    <ThemeContext.Provider value={{ ...parent, theme, styles }}>
      {children}
    </ThemeContext.Provider>
  );
}
