import { View, Text } from 'react-native';
import { useSync } from '@/src/providers/SyncProvider';
import { useAppTheme } from './ThemeProvider';
import { ActionButton } from './ActionButton';
function describe(value: unknown): string {
  if (value == null) return 'Removed';
  if (typeof value !== 'object') return String(value);
  return Object.entries(value)
    .filter(([k, v]) => v != null && k !== 'date')
    .map(([k, v]) => `${k.replace(/([A-Z])/g, ' $1')}: ${describe(v)}`)
    .join(' · ');
}
export function SyncStatus() {
  const { store, status, error, retry, resolve } = useSync();
  const { styles: g } = useAppTheme();
  if (!store) return null;
  const conflicts = Object.entries(store.conflicts);
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityLiveRegion="polite" style={g.caption}>
        {status === 'synced'
          ? 'Synced'
          : status === 'pending'
            ? 'Saved on this device · waiting to sync'
            : status === 'syncing'
              ? 'Syncing changes…'
              : status === 'conflict'
                ? 'Conflicting changes need review'
                : 'Saved on this device · sync needs attention'}{' '}
        · {store.pending.length} pending
      </Text>
      {!!error && <Text style={g.caption}>{error}</Text>}
      {store.lastSync && (
        <Text style={g.caption}>
          Last synced {new Date(store.lastSync).toLocaleString()}
        </Text>
      )}
      <ActionButton
        onPress={() => {
          void retry();
        }}
      >
        Sync now
      </ActionButton>
      {conflicts.map(([key, c]) => (
        <View key={key} style={{ gap: 8 }}>
          <Text style={g.body}>
            Changes to{' '}
            {key.startsWith('day:') ? 'the entry for ' + key.slice(4) : key}{' '}
            differ between devices. Choose which version to keep.
          </Text>
          <Text selectable style={g.caption}>
            This device: {describe(c.operation.value)}
          </Text>
          <Text selectable style={g.caption}>
            Cloud: {describe(c.remote.value)}
          </Text>
          <ActionButton
            onPress={() => {
              void resolve(key, 'local');
            }}
          >
            Keep this device’s version
          </ActionButton>
          <ActionButton
            onPress={() => {
              void resolve(key, 'remote');
            }}
          >
            Keep cloud version
          </ActionButton>
        </View>
      ))}
      {__DEV__ && (
        <Text selectable style={g.caption}>
          Sync diagnostics · cursor {store.cursor} · generation{' '}
          {store.generation} · conflicts {conflicts.length}
        </Text>
      )}
    </View>
  );
}
