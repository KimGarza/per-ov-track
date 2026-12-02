import { createContext, useContext, useMemo, useState, useEffect, useCallback, type PropsWithChildren } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createGlobalStyles, entryTones, defaultThemeName, themes, type ThemeName } from '@/constants/Theme';
function useThemeState() {
  const [todayMarker, setTodayMarker] = useState<'circle' | 'heart'>('circle');
  const [name, setName] = useState<ThemeName>(defaultThemeName);
  useEffect(() => { void AsyncStorage.getItem('crimson-rhythm:theme:v1').then(saved => { if (saved && saved in themes) setName(saved as ThemeName); }).catch(() => {}); }, []);
  const changeTheme = useCallback((value: ThemeName) => { setName(value); void AsyncStorage.setItem('crimson-rhythm:theme:v1', value).catch(() => {}); }, []);
  const theme = themes[name];
  const styles = useMemo(() => createGlobalStyles(theme), [theme]);
  return { name, setName: changeTheme, theme, styles, todayMarker, setTodayMarker };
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
