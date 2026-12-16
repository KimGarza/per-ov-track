import { useRef, useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ageBandFor, authorizeAge, requestParentNotice } from '@/src/services/ageEnrollment';
import { validEmail } from '@/utils/authValidation';
import { AuthButton } from './AuthButton';
import { AuthErrorNotice, AuthField } from './AuthFields';
import { useAppTheme } from './ThemeProvider';
import { Text } from './Themed';

export function AgeEnrollment({ method, email, onClose, onContinue }: {
  method: 'native' | 'federated';
  email?: string;
  onClose: () => void;
  onContinue: (ticket: string) => void;
}) {
  const { styles: g } = useAppTheme();
  const [age, setAge] = useState('');
  const [needsParent, setNeedsParent] = useState(false);
  const [parentEmail, setParentEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  async function run(work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not continue. Please try again.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function continueEnrollment() {
    const ageBand = ageBandFor(age);
    if (!ageBand) {
      setError('Enter your age in years.');
      return;
    }
    if (ageBand === 'under13' && !needsParent) {
      setError('');
      setNeedsParent(true);
      return;
    }
    if (needsParent && !code.trim()) {
      setError('Enter the approval code your parent received.');
      return;
    }
    void run(async () => {
      const ticket = await authorizeAge({
        ageBand, method, email: needsParent ? undefined : email, parentCode: needsParent ? code : undefined,
      });
      onContinue(ticket);
    });
  }

  function sendNotice() {
    if (!validEmail(parentEmail.trim())) {
      setError('Enter a valid parent or guardian email address.');
      return;
    }
    void run(async () => {
      await requestParentNotice(parentEmail.trim());
      setSent(true);
    });
  }

  function close() {
    if (!inFlight.current) onClose();
  }

  return (
    <Modal visible onRequestClose={close} animationType="none">
      <SafeAreaView style={g.screen}>
        <ScrollView contentContainerStyle={g.authPage} keyboardShouldPersistTaps="handled">
          <View style={g.authContainer}>
            <Text accessibilityRole="header" style={g.heading}>{needsParent ? 'Parent or guardian approval' : 'How old are you?'}</Text>
            {!!error && <AuthErrorNotice>{error}</AuthErrorNotice>}
            {needsParent ? (
              <>
                <Text style={g.body}>Ask a parent or guardian to approve your account. We’ll email them a consent form. After we review the signed form, they’ll receive a code you can use here.</Text>
                <AuthField label="Parent or guardian email" value={parentEmail} onChange={setParentEmail} disabled={busy} />
                <AuthButton label="Email the consent form" onPress={sendNotice} disabled={busy} />
                {sent && <Text accessibilityLiveRegion="polite" style={g.body}>We sent the form. You can leave this screen and come back when you have the approval code.</Text>}
                <AuthField label="Parent approval code" value={code} onChange={setCode} disabled={busy} input="text" />
                <AuthButton primary label="Continue with approval" onPress={() => continueEnrollment()} disabled={busy} />
              </>
            ) : (
              <>
                <Text style={g.body}>Enter your age in years to continue.</Text>
                <AuthField label="Age in years" value={age} onChange={setAge} disabled={busy} input="age" onSubmit={() => continueEnrollment()} />
                <AuthButton primary label="Continue" onPress={() => continueEnrollment()} disabled={busy} />
              </>
            )}
            <AuthButton label="Cancel" onPress={close} disabled={busy} />
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
