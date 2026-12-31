import { notificationDelivery } from './notification-delivery.mjs';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import {
  CognitoIdentityProviderClient,
  ListUsersCommand,
  AdminDeleteUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from '@aws-sdk/client-secrets-manager';
import { cancelDeletedAccountRenewals, fetchBillingStatus } from './billing.mjs';
// IAM-only, outside the VPC. No database permissions and no public function URL.
const options = {
  maxAttempts: 1,
  requestHandler: { requestTimeout: 5000, connectionTimeout: 2000 },
};
const poolId = () => process.env.COGNITO_USER_POOL_ID;
const attribute = (user, name) => user.UserAttributes?.find((item) => item.Name === name)?.Value;
async function verifiedIdentity(client, username) {
  try {
    const user = await client.send(new AdminGetUserCommand({ UserPoolId: poolId(), Username: username }));
    if (!user.Enabled || !user.Username || attribute(user, 'email_verified') !== 'true' ||
        !attribute(user, 'sub')) return null;
    return user;
  } catch (error) {
    if (error.name === 'UserNotFoundException') return null;
    throw error;
  }
}

const isGoogleGmail = (user) => /^google_/i.test(user.Username) &&
  attribute(user, 'email')?.trim().toLowerCase().endsWith('@gmail.com');
async function recoverableIdentity(client, username, purpose, accountBound = false) {
  const user = await verifiedIdentity(client, username);
  if (purpose === 'signup' && user?.UserStatus === 'EXTERNAL_PROVIDER')
    return isGoogleGmail(user) || /^signinwithapple_/i.test(user.Username) ? user : null;
  if (purpose === 'signup') return null;
  if (!user || !['CONFIRMED', 'RESET_REQUIRED'].includes(user.UserStatus) ||
      (!accountBound && /^google_/i.test(user.Username) && !isGoogleGmail(user))) return null;
  return user;
}

async function setPermanentPassword(client, username, password) {
  try {
    await client.send(new AdminSetUserPasswordCommand({
      UserPoolId: poolId(), Username: username, Password: password, Permanent: true,
    }));
    return { updated: true };
  } catch (error) {
    if (['InvalidPasswordException', 'PasswordHistoryPolicyViolationException'].includes(error.name))
      return { invalidPassword: true };
    if (error.name === 'UserNotFoundException') return { updated: false };
    throw error;
  }
}
export async function handler(event) {
  if (event.requestContext) throw new Error('IAM invocation required');
  if (['billing', 'billing-deletion', 'billing-health'].includes(event.operation)) {
    if (event.operation === 'billing-deletion' && process.env.APP_ENV !== 'prod')
      throw new Error('Real subscription cancellation is unavailable outside production');
    if (typeof event.billingId !== 'string' || event.billingId.length > 200)
      throw new Error('Invalid billing identity');
    const secret = await new SecretsManagerClient(options).send(
      new GetSecretValueCommand({
        SecretId: process.env.REVENUECAT_SECRET_ARN,
      }),
    );
    if (event.operation === 'billing-health') {
      const options = { userId: event.billingId, apiKey: JSON.parse(secret.SecretString).secretApiKey };
      const test = await fetchBillingStatus({ ...options, testOnly: true });
      const environment = await fetchBillingStatus({
        ...options, allowSandbox: ['dev', 'stage'].includes(process.env.APP_ENV),
      });
      return { test: test.active && test.sandbox === true, active: environment.active };
    }
    return (event.operation === 'billing-deletion' ? cancelDeletedAccountRenewals : fetchBillingStatus)({
      userId: event.billingId,
      apiKey: JSON.parse(secret.SecretString).secretApiKey,
      allowSandbox: ['dev', 'stage'].includes(process.env.APP_ENV),
    });
  }
  if (event.operation === 'account-notification') {
    const delivery = notificationDelivery(process.env.APP_ENV, process.env.DEV_NOTIFICATION_INBOX);
    if (!delivery.enabled || typeof event.email !== 'string' ||
        (delivery.recipient && event.email.trim().toLowerCase() !== delivery.recipient) ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(event.email) || typeof event.subject !== 'string' ||
        event.subject.length>140 || typeof event.body !== 'string' || event.body.length>2000)
      throw new Error('Invalid account notification');
    await new SESv2Client(options).send(new SendEmailCommand({
      FromEmailAddress: process.env.SUPPORT_SENDER_EMAIL,
      ReplyToAddresses: ['support@crimsonrhythm.app'],
      Destination: { ToAddresses: [event.email] },
      Content: { Simple: { Subject: { Data: event.subject }, Body: { Text: { Data: event.body } } } },
    }));
    return { sent: true };
  }
  if (event.operation === 'support') {
    const m = event.message;
    if (
      !m ||
      typeof m.id !== 'string' ||
      typeof m.message !== 'string' ||
      m.message.length > 4000
    )
      throw new Error('Invalid message');
    await new SESv2Client(options).send(
      new SendEmailCommand({
        FromEmailAddress: process.env.SUPPORT_SENDER_EMAIL,
        Destination: { ToAddresses: ['support@crimsonrhythm.app'] },
        ReplyToAddresses: m.reply_email ? [m.reply_email] : undefined,
        Content: {
          Simple: {
            Subject: { Data: 'Crimson Rhythm support: ' + m.category },
            Body: { Text: { Data: 'Reference: ' + m.id + (m.reply_name ? '\nName: ' + m.reply_name : '') + '\n' + m.message } },
          },
        },
      }),
    );
    return { sent: true };
  }
  if (event.operation === 'recovery-lookup') {
    const client = new CognitoIdentityProviderClient(options);
    if (event.username && event.sub) {
      const user = await recoverableIdentity(client, event.username, 'reset', true);
      const email = user && attribute(user, 'email')?.trim().toLowerCase();
      return email && attribute(user, 'sub') === event.sub
        ? { username: user.Username, sub: event.sub, email } : null;
    }
    const user = await recoverableIdentity(client, event.email, event.purpose);
    return user && attribute(user, 'email')?.trim().toLowerCase() === event.email
      ? { username: user.Username, sub: attribute(user, 'sub') }
      : null;
  }
  if (event.operation === 'recovery-email') {
    if (!event.deliver) return { sent: false };
    if (typeof event.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(event.email) ||
        !/^\d{8}$/.test(event.code)) throw new Error('Invalid recovery delivery');
    try {
      await new SESv2Client(options).send(new SendEmailCommand({
        FromEmailAddress: process.env.SUPPORT_SENDER_EMAIL,
        Destination: { ToAddresses: [event.email] },
        Content: { Simple: {
          Subject: { Data: event.purpose === 'delete-account' ? 'Crimson Rhythm account deletion code'
            : event.purpose === 'signup' ? 'Crimson Rhythm sign-up verification code' : 'Crimson Rhythm password reset code' },
          Body: { Text: { Data: `Your verification code is ${event.code}. It expires in 10 minutes. If you did not request it, ignore this email.` } },
        } },
      }));
    } catch (error) {
      console.error('Recovery email rejected', {
        name: error.name, status: error.$metadata?.httpStatusCode, requestId: error.$metadata?.requestId,
      });
      return { sent: false };
    }
    return { sent: true };
  }
  if (event.operation === 'cognito-sign-in-profile') {
    const client = new CognitoIdentityProviderClient(options);
    const user = await verifiedIdentity(client, event.username);
    if (!user || attribute(user, 'sub') !== event.sub) return null;
    return {
      hasNativePassword: ['CONFIRMED', 'RESET_REQUIRED'].includes(user.UserStatus),
      identities: attribute(user, 'identities'),
    };
  }
  if (event.operation === 'recovery-complete') {
    const client = new CognitoIdentityProviderClient(options);
    const user = await recoverableIdentity(client, event.username, event.purpose, event.accountBound === true);
    if (!user || attribute(user, 'sub') !== event.sub ||
        attribute(user, 'email')?.trim().toLowerCase() !== event.email) return { updated: false };
    return setPermanentPassword(client, user.Username, event.password);
  }
  if (event.operation === 'list-dev-reset-subjects') {
    if (process.env.APP_ENV !== 'dev' ||
        process.env.AWS_LAMBDA_FUNCTION_NAME !== 'crimrhyth-dev-external-relay')
      throw new Error('Dev reset is only available in the dev relay');
    const client = new CognitoIdentityProviderClient(options);
    const page = await client.send(new ListUsersCommand({
      UserPoolId: poolId(), Limit: 25, PaginationToken: event.cursor ?? undefined,
      ...(typeof event.sub === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(event.sub) && { Filter: `sub = "${event.sub}"` }),
    }));
    const isTester = user => attribute(user, 'email_verified') === 'true' &&
      attribute(user, 'email')?.trim().toLowerCase() === 'testeraccount@crimsonrhythm.app';
    const users = page.Users ?? [];
    const subjects = users.filter(user => !isTester(user)).map(user => attribute(user, 'sub'));
    if (subjects.some(sub => !sub)) throw new Error('Cognito profile is missing its subject');
    return { subjects, next: page.PaginationToken ?? null, preserved: users.some(isTester) };
  }
  if (event.operation === 'delete-identity') {
    if (
      typeof event.sub !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(event.sub)
    )
      throw new Error('Invalid identity');
    const client = new CognitoIdentityProviderClient(options);
    let username = event.username;
    if (typeof username === 'string' && username) {
      try {
        const user = await client.send(new AdminGetUserCommand({ UserPoolId: poolId(), Username: username }));
        if (attribute(user, 'sub') !== event.sub || user.Username !== username)
          throw new Error('Deletion identity mismatch');
      } catch (error) {
        if (error.name === 'UserNotFoundException') return { deleted: true };
        throw error;
      }
    } else {
      const identity = await client.send(new ListUsersCommand({
        UserPoolId: poolId(), Filter: `sub = "${event.sub}"`, Limit: 2,
      }));
      if (!identity.Users?.length) return { deleted: true };
      if (identity.Users.length !== 1) throw new Error('Identity ambiguous');
      username = identity.Users[0].Username;
    }
    try {
      await client.send(
        new AdminDeleteUserCommand({
          UserPoolId: process.env.COGNITO_USER_POOL_ID,
          Username: username,
        }),
      );
    } catch (e) {
      if (e.name !== 'UserNotFoundException') throw e;
    }
    return { deleted: true };
  }
  throw new Error('Unsupported operation');
}
