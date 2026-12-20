import { ScrollView, Text, Linking } from 'react-native';
import { SurfacePage } from '@/components/SurfacePage';
import { router } from 'expo-router';
import { ActionButton } from '@/components/ActionButton';
import { useAppTheme } from '@/components/ThemeProvider';
import { useAuth } from '@/src/providers/AuthProvider';
export default function DeleteAccount() {
  const { styles: g } = useAppTheme();
  const { session } = useAuth();
  return (
    <SurfacePage><ScrollView contentContainerStyle={g.content}>
      <Text style={g.heading}>Delete your Crimson Rhythm account</Text>
      <Text style={g.body}>
        You can request deletion without reinstalling or purchasing. Email
        support@crimsonrhythm.app from your registered email address with the
        subject Account deletion. We will verify ownership before processing
        your request. Do not send your password or health records.
      </Text>
      <ActionButton
        onPress={() => {
          void Linking.openURL(
            'mailto:support@crimsonrhythm.app?subject=Account%20deletion',
          );
        }}
      >
        Email deletion request
      </ActionButton>
      {session && (
        <ActionButton onPress={() => router.push('/account')}>
          Open account options
        </ActionButton>
      )}
      <Text style={g.body}>
        Deletion removes your account, cycle and journal records, and database
        support messages. A keyed identifier and original free-access deadline
        remain for repeat-trial prevention. Delivered support email and backups
        require separate processing. A minimal keyed refund-abuse restriction may also be retained.
        Google Play renewal cancellation is requested automatically during in-app deletion;
        Apple subscriptions must be canceled through Apple. Store refund requests remain separate.
      </Text>
      <Text style={g.body}>
        If you used Sign in with Apple, you can also disconnect Crimson Rhythm
        in your Apple Account settings after submitting the deletion request.
      </Text>
      <ActionButton variant="quiet" onPress={() => {
        void Linking.openURL("https://support.apple.com/en-us/102571");
      }}>
        Apple instructions for disconnecting
      </ActionButton>
    </ScrollView></SurfacePage>
  );
}
