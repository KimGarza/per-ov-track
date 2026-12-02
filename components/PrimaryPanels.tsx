import { SupportContent } from './SupportContent';
import { ClearCycleData } from './ClearCycleData';
import { AccountContent } from './AccountContent';
import { BillingContent } from './BillingContent';
import { Pressable, View } from 'react-native';
import { useCycleData } from './CycleDataProvider';
import { analyzeCycles } from '@/utils/cycleInsights';
import { dateKey } from '@/utils/cycle';
import { Text } from '@/components/Themed';
import { themeOptions } from '@/constants/Theme';
import { useAppTheme } from './ThemeProvider';
import { BibleGuidance } from './BibleGuidance';
import { InsightsContent } from './InsightsContent';
import { JournalContent } from './JournalContent';

export type PrimaryPanel = 'account' | 'account-options' | 'password' | 'delete-account' | 'themes' | 'settings' | 'billing' | 'subscription' | 'insights' | 'faith' | 'journal' | 'support' | 'privacy';
export const panelTitles: Record<PrimaryPanel, string> = { account: 'My Account', 'account-options': 'Account options', password: 'Change password', 'delete-account': 'Delete account', themes: 'Themes', settings: 'Settings', billing: 'Billing', subscription: 'Subscription', insights: 'Insights', faith: 'Faith & guidance', journal: 'Journal & goals', support: 'Help & Support', privacy: 'Privacy & Data' };
export function PrimaryPanels({ panel, onClose, onChange }: { panel: PrimaryPanel; onClose: () => void; onChange: (panel: PrimaryPanel) => void }) {
  const { theme, styles: g, setName } = useAppTheme();
  const { data, onboarding } = useCycleData();
  const insights = analyzeCycles(data, dateKey(new Date()), onboarding);
  if (panel === 'account' || panel === 'account-options' || panel === 'password' || panel === 'delete-account') return <AccountContent section={panel} onNavigate={onChange} />;
  if (panel === 'billing' || panel === 'subscription') return <BillingContent />;
  if (panel === 'insights') return <InsightsContent />;
  if (panel === 'journal') return <JournalContent />;
  if (panel === 'faith') return <BibleGuidance />;
  if (panel === 'themes') return <View>{themeOptions.map(option => <Pressable key={option.id} accessibilityRole="button" accessibilityLabel={option.label} onPress={() => { setName(option.id); onClose(); }} style={g.outlineButton}><Text style={g.label}>{option.label}</Text></Pressable>)}</View>;
  if (panel === 'privacy') return <View style={{ gap: 14 }}>
    <Text style={g.sectionHeading}>Your information</Text>
    <Text style={g.body}>Your cycle entries and journal belong to your account. You can clear cycle data in Cycle Settings or permanently delete your account in My Account.</Text>
    <Text style={g.body}>Your records sync with our private cloud database when you are online. Some information is also stored on this device for offline access.</Text>
    <Text style={g.body}>Subscriptions are processed by Google Play or Apple and managed through RevenueCat. Your cycle and journal entries are not sent to RevenueCat.</Text>
    <Text style={g.caption}>For privacy questions, contact support@crimsonrhythm.app.</Text>
  </View>;
  if (panel === 'support') return <SupportContent onClose={onClose} />;
  if (panel === 'settings') return <View style={{ gap: theme.spacing.md }}>
    <Text style={g.sectionHeading}>Your cycle</Text>
    <Text style={g.body}>Typical cycle: {insights.cycleLength} days · Period: {insights.periodLength} days</Text>
    <Text style={g.caption}>Your estimates improve as you track.</Text>
    <ClearCycleData />
  </View>;
  return null;
}
