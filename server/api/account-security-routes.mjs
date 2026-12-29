import { accountForSubject, accountSignInMethods } from './accounts.mjs';
import { verifyDeletionEmail } from './account-deletion-verification.mjs';
import { handlePasswordRecovery } from './password-recovery.mjs';

export async function handleAccountSecurityRoutes({
  method, path, event, tokenFamily, authSubject, userId, getDb, relay, recoveryBody, recoveryServices, json,
}) {
  const deletionVerification = method === 'POST' && path.match(/(?:^|\/)users\/me\/deletion-verification\/(start|verify)$/)?.[1];
  if (deletionVerification) {
    let input;
    try { input = recoveryBody(event); } catch { return json(400, { error: 'Invalid verification request' }); }
    if (!tokenFamily) return json(403, { error: 'Sign in again before deleting your account.' });
    try {
      const db = await getDb();
      const user = await accountForSubject(db, userId);
      if (!user?.email_verified || !user.email?.trim()) return json(409, { error: 'Email verification is unavailable for this account' });
      const services = await recoveryServices(db, true);
      const result = await verifyDeletionEmail({
        db, secret: services.secret, userId: user.id, session: [authSubject, tokenFamily],
        action: deletionVerification, code: input.code, send: services.send,
        resolveEmail: () => user.email.trim().toLowerCase(),
      });
      return json(result.status, result.body);
    } catch (error) {
      console.error('Deletion verification unavailable', { name: error.name, code: error.code });
      return json(503, { error: 'Account verification is temporarily unavailable' });
    }
  }
  const accountRecovery = method === 'POST' && path.match(/(?:^|\/)users\/me\/password-reset\/(start|verify|complete)$/)?.[1];
  const recoveryOptions = method === 'GET' && path.endsWith('/users/me/password-reset');
  if (accountRecovery || recoveryOptions) {
    let body = {};
    try {
      if (accountRecovery) body = recoveryBody(event);
    } catch {
      return json(400, { error: 'Invalid password reset request.' });
    }
    try {
      const db = await getDb();
      const signIn = await accountSignInMethods(db, userId);
      if (!signIn) return json(404, { error: 'Account not initialized' });
      if (recoveryOptions) return json(200, { methods: signIn.methods });
      if (!signIn.native?.username) return json(409, { error: 'Password sign-in is unavailable for this account.' });
      const result = await handlePasswordRecovery({
        action: accountRecovery, body,
        account: { id: signIn.id, lookup: () => relay('recovery-lookup', signIn.native) },
        ...await recoveryServices(db, true),
      });
      return json(result.status, result.body);
    } catch (error) {
      console.error('Account password recovery unavailable', { name: error.name, code: error.code });
      return json(503, { error: 'Password recovery is temporarily unavailable. Please try again.' });
    }
  }
  return null;
}
