import { Redirect } from 'expo-router';
import { useAuth } from '@/src/providers/AuthProvider';
export default function Entry() {
  const { session, termsAccepted, accountPending } = useAuth();
  if (!session) return <Redirect href="/welcome" />;
  if (accountPending) return <Redirect href="/account-check" />;
  if (!termsAccepted) return <Redirect href="/terms-consent" />;
  if (session.namePromptPending) return <Redirect href="/preferred-name" />;
  return <Redirect href="/subscribe" />;
}
