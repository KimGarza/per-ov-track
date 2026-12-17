import { Redirect } from 'expo-router';
import { useAuth } from '@/src/providers/AuthProvider';
export default function Entry() {
  const { session, termsAccepted, accountPending } = useAuth();
  return <Redirect href={session ? (accountPending ? '/account-check' : termsAccepted ? (session.namePromptPending ? '/preferred-name' : '/cycle-intro') : '/terms-consent') : '/welcome'} />;
}
