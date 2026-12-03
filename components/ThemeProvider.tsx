import { reportError } from "@/src/services/diagnostics";
import {
  createContext,
  useContext,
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
  entryTones,
  defaultThemeName,
  themes,
  type ThemeName,
} from "@/constants/Theme";
import { useAuth } from "@/src/providers/AuthProvider";
function useThemeState() {
  const { profile, termsAccepted } = useAuth();
  const account = termsAccepted ? profile?.sub : undefined;
  const choice = useRef(0);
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
        if (active && choice.current === revision)
          setSavedTheme({
            account,
            name:
              saved && saved in themes
                ? (saved as ThemeName)
                : defaultThemeName,
          });
      })
      .catch((error) => reportError("theme-cache", error));
    return () => {
      active = false;
    };
  }, [account]);
  const applyTheme = useCallback(
    (value: ThemeName) => {
      if (!account) return;
      choice.current++;
      setSavedTheme({ account, name: value });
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
      void writer
        .current(value)
        .then(() => {
          if (choice.current === revision) {
            setSavedTheme({ account, name: value });
            setThemeError("");
          }
        })
        .catch((error) => {
          reportError("theme-save", error);
          setThemeError(
            "Your theme could not be saved. Your previous choice is kept.",
          );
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
const ThemeContext = createContext<ReturnType<typeof useThemeState> | null>(
  null,
);
export function AppThemeProvider({ children }: PropsWithChildren) {
  const value = useThemeState();
  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}
export function useAppTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useAppTheme requires AppThemeProvider");
  return value;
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
            colors: { ...parent.theme.colors, ...entryTones[tone] },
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
