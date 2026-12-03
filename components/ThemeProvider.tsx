import { createContext, useContext, useMemo, useState, useEffect, useCallback, type PropsWithChildren } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createGlobalStyles, entryTones, defaultThemeName, themes, type ThemeName } from '@/constants/Theme';
import { useAuth } from '@/src/providers/AuthProvider';
function useThemeState() {
  const { profile } = useAuth();
  const account = profile?.sub;
  const [todayMarker, setTodayMarker] = useState<'circle' | 'heart'>('circle');
  const [savedTheme, setSavedTheme] = useState<{ account: string; name: ThemeName } | null>(null);
  useEffect(() => {
    let active = true;
    if (!account) return () => { active = false; };
    void AsyncStorage.getItem(`crimson-rhythm:theme:v1:${account}`).then(saved => {
      if (active) setSavedTheme({ account, name: saved && saved in themes ? saved as ThemeName : defaultThemeName });
    }).catch(() => {});
    return () => { active = false; };
  }, [account]);
  const changeTheme = useCallback((value: ThemeName) => {
    if (!account) return;
    setSavedTheme({ account, name: value });
    void AsyncStorage.setItem(`crimson-rhythm:theme:v1:${account}`, value).catch(() => {});
  }, [account]);
  const nameForSession = account && savedTheme?.account === account ? savedTheme.name : defaultThemeName;
  const theme = themes[nameForSession];
  const styles = useMemo(() => createGlobalStyles(theme), [theme]);
  return { name: nameForSession, setName: changeTheme, theme, styles, todayMarker, setTodayMarker };
}
const ThemeContext = createContext<ReturnType<typeof useThemeState> | null>(null);
export function AppThemeProvider({ children }: PropsWithChildren) {
  const value = useThemeState();
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
export function useAppTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useAppTheme requires AppThemeProvider');
  return value;
}
export function EntryTone({ tone, children }: PropsWithChildren<{ tone: 'past' | 'future' | null }>) {
  const parent = useAppTheme();
  const theme = useMemo(() => tone ? { ...parent.theme, colors: { ...parent.theme.colors, ...entryTones[tone] } } : parent.theme, [parent.theme, tone]);
  const styles = useMemo(() => createGlobalStyles(theme), [theme]);
  return <ThemeContext.Provider value={{ ...parent, theme, styles }}>{children}</ThemeContext.Provider>;
}
