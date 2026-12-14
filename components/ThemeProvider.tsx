import { mixColor } from "@/utils/cycle";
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
  entryMarkerTones,
  defaultThemeName,
  resolveThemeName,
  themes,
  type ThemeName,
} from "@/constants/Theme";
import { useAuth } from "@/src/providers/AuthProvider";
function useThemeState() {
  const { session, profile, termsAccepted } = useAuth();
  const account = session && termsAccepted ? profile?.sub : undefined;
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
            name: resolveThemeName(saved),
          });
      })
      .catch((error) => reportError("theme-cache", error));
    return () => {
      active = false;
    };
  }, [account]);
  const applyTheme = useCallback(
    (value: string) => {
      if (!account) return;
      choice.current++;
      setSavedTheme({ account, name: resolveThemeName(value) });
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
  const colorKey = account ? `crimson-rhythm:journal-background:v1:${account}:${nameForSession}` : undefined;
  const colorRevision = useRef(0);
  const [journalColor, setJournalColor] = useState<{ key: string; value: string | null }>();
  useEffect(() => {
    if (!colorKey) return;
    let active = true;
    const revision = colorRevision.current;
    void AsyncStorage.getItem(colorKey).then(value => {
      if (active && revision === colorRevision.current)
        setJournalColor({ key: colorKey, value: value && /^#[0-9a-f]{6}$/i.test(value) ? value : null });
    }).catch(error => reportError("journal-background-load", error));
    return () => { active = false; };
  }, [colorKey]);
  const setJournalBackground = async (value: string | null) => {
    if (!colorKey) throw new Error("Sign in to save this color.");
    const revision = ++colorRevision.current;
    if (value) {
      if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error("Enter a six-digit hex color.");
      await AsyncStorage.setItem(colorKey, value);
    } else {
      await AsyncStorage.removeItem(colorKey);
    }
    if (revision === colorRevision.current) setJournalColor({ key: colorKey, value });
  };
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
    journalBackground: (journalColor && journalColor.key === colorKey ? journalColor.value : null) ?? theme.colors.calendarInterior,
    setJournalBackground,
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
