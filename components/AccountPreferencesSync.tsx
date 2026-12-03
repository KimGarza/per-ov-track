import { discardDraft } from '@/src/services/sync/engine';
import { useAuth } from '@/src/providers/AuthProvider';
import { defaultOnboarding } from '@/utils/onboarding';
import { useEffect, useRef } from 'react';
import { useSync, visible } from '@/src/providers/SyncProvider';
import { useAppTheme } from './ThemeProvider';
import { themes, type ThemeName } from '@/constants/Theme';
export function AccountPreferencesSync() {
  const { store, write } = useSync();
  const { applyTheme, registerThemeWriter } = useAppTheme();
  const { profile } = useAuth();
  const promoting = useRef(false);
  const remote = store ? visible(store, 'theme')?.name : undefined;
  useEffect(() => {
    if (typeof remote === 'string' && remote in themes) applyTheme(remote as ThemeName);
  }, [remote, applyTheme]);
  useEffect(() => {
    registerThemeWriter(store ? name => write({ theme: { name } }) : null);
    return () => registerThemeWriter(null);
  }, [store, write, registerThemeWriter]);
  useEffect(() => {
    if (!store?.hydrated || !store.drafts?.['cycle-intro-skipped'] || !profile?.sub || promoting.current) return;
    promoting.current = true;
    const account = profile.sub;
    void write(current => {
      const saved = visible(current, 'settings');
      return { settings: { ...defaultOnboarding(), ...saved, questionnaireStatus: saved?.questionnaireStatus ?? 'skipped' } };
    }).then(() => discardDraft(account, 'cycle-intro-skipped')).catch(() => {}).finally(() => { promoting.current = false; });
  }, [store, profile, write]);
  return null;
}
