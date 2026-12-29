import { ScrollView, Text, Linking, View } from 'react-native';
import { SurfacePage, backToPreviousScreen } from '@/components/SurfacePage';
import { useCallback, useRef } from 'react';
import { AccountContent } from '@/components/AccountContent';
import { PanelNavigationGuard } from '@/components/PanelNavigationGuard';
import { ModalCloseButton } from '@/components/ModalCloseButton';
import { ActionButton } from '@/components/ActionButton';
import { useAppTheme } from '@/components/ThemeProvider';
import { useAuth } from '@/src/providers/AuthProvider';
export default function DeleteAccount() {
  const { styles: g } = useAppTheme();
  const { session, accountPending } = useAuth();
  const guard = useRef<(() => void) | undefined>(undefined);
  const registerGuard = useCallback((onBlocked: () => void) => {
    guard.current = onBlocked;
    return () => { if (guard.current === onBlocked) guard.current = undefined; };
  }, []);
  const close = () => (guard.current ?? backToPreviousScreen)();
  const canDelete = !!session && !accountPending;

  return (
    <PanelNavigationGuard.Provider value={registerGuard}>
    <SurfacePage header={<View style={{ alignItems: 'flex-end', paddingHorizontal: 16 }}>
      <ModalCloseButton label="Close delete account" onPress={close} />
    </View>}>
    <ScrollView contentContainerStyle={g.content} keyboardShouldPersistTaps="handled">
      <Text style={g.heading}>Delete your Crimson Rhythm account</Text>
      {!canDelete && <>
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
      </>}
      {canDelete && (
        <AccountContent section="delete-account" onNavigate={() => {}} />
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
    </ScrollView>
    </SurfacePage>
    </PanelNavigationGuard.Provider>
  );
}
