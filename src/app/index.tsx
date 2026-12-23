import { Redirect } from 'expo-router';
import { useAuth } from '@/src/providers/AuthProvider';
import { entryRoute } from '@/src/services/entryRoute';

export default function Entry() {
  return <Redirect href={`/${entryRoute(useAuth())}`} />;
}
