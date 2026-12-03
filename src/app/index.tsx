import { Redirect } from 'expo-router';
import { useAuth } from '@/src/providers/AuthProvider';
export default function Entry() {
  const { session, termsAccepted } = useAuth();
  return <Redirect href={session ? (termsAccepted ? '/subscribe' : '/terms-consent') : '/welcome'} />;
}
