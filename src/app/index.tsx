import { Redirect } from 'expo-router';
import { useAuth } from '@/src/providers/AuthProvider';
export default function Entry() {
  const { session, termsAccepted, accountPending } = useAuth();
  return <Redirect href={session ? (accountPending ? '/account-check' : termsAccepted ? '/cycle-intro' : '/terms-consent') : '/welcome'} />;
}
