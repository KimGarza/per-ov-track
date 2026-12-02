import { useEffect, useRef } from 'react';
import { useSync, visible } from '@/src/providers/SyncProvider';
import { useAppTheme } from './ThemeProvider';
import { themes, type ThemeName } from '@/constants/Theme';
export function AccountPreferencesSync() {
  const { store, write } = useSync();
  const { name, setName } = useAppTheme();
  const previous = useRef(name),
    applying = useRef(false);
  const remote = store ? visible(store, 'theme')?.name : undefined;
  useEffect(() => {
    if (
      typeof remote === 'string' &&
      remote in themes &&
      remote !== previous.current
    ) {
      applying.current = true;
      previous.current = remote as ThemeName;
      setName(remote as ThemeName);
    }
  }, [remote, setName]);
  useEffect(() => {
    if (applying.current) {
      applying.current = false;
      return;
    }
    if (previous.current === name) return;
    const before = previous.current;
    previous.current = name;
    if (store)
      void write({ theme: { name } }).catch(() => {
        applying.current = true;
        previous.current = before;
        setName(before);
      });
  }, [name, store, write, setName]);
  return null;
}
