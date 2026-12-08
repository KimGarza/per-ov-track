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
import { fetchBillingStatus } from './billing.mjs';
// IAM-only, outside the VPC. No database permissions and no public function URL.
const options = {
  maxAttempts: 1,
  requestHandler: { requestTimeout: 5000, connectionTimeout: 2000 },
};
const poolId = () => process.env.COGNITO_USER_POOL_ID;
const attribute = (user, name) => user.UserAttributes?.find((item) => item.Name === name)?.Value;
async function recoverableIdentity(client, username) {
  try {
    const user = await client.send(new AdminGetUserCommand({ UserPoolId: poolId(), Username: username }));
    if (!user.Enabled || !['CONFIRMED', 'RESET_REQUIRED'].includes(user.UserStatus) ||
        !user.Username || /^(google|signinwithapple)_/i.test(user.Username) ||
        attribute(user, 'email_verified') !== 'true' || !attribute(user, 'sub')) return null;
    return user;
  } catch (error) {
    if (error.name === 'UserNotFoundException') return null;
    throw error;
  }
}
export async function handler(event) {
  if (event.requestContext) throw new Error('IAM invocation required');
  if (event.operation === 'billing') {
    if (typeof event.billingId !== 'string' || event.billingId.length > 200)
      throw new Error('Invalid billing identity');
    const secret = await new SecretsManagerClient(options).send(
      new GetSecretValueCommand({
        SecretId: process.env.REVENUECAT_SECRET_ARN,
      }),
    );
    return fetchBillingStatus({
      userId: event.billingId,
      apiKey: JSON.parse(secret.SecretString).apiKey,
      allowSandbox: process.env.APP_ENV !== 'prod',
    });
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
            Body: { Text: { Data: 'Reference: ' + m.id + '\n' + m.message } },
          },
        },
      }),
    );
    return { sent: true };
  }
  if (event.operation === 'recovery-lookup') {
    const client = new CognitoIdentityProviderClient(options);
    const user = await recoverableIdentity(client, event.email);
    return user && attribute(user, 'email')?.trim().toLowerCase() === event.email
      ? { username: user.Username, sub: attribute(user, 'sub') }
      : null;
  }
  if (event.operation === 'recovery-email') {
    if (!event.deliver) return { sent: false };
    if (typeof event.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(event.email) ||
        !/^\d{8}$/.test(event.code)) throw new Error('Invalid recovery delivery');
    await new SESv2Client(options).send(new SendEmailCommand({
      FromEmailAddress: process.env.SUPPORT_SENDER_EMAIL,
      Destination: { ToAddresses: [event.email] },
      Content: { Simple: {
        Subject: { Data: 'Crimson Rhythm password reset code' },
        Body: { Text: { Data: `Your password reset code is ${event.code}. It expires in 10 minutes. If you did not request it, ignore this email.` } },
      } },
    }));
    return { sent: true };
  }
  if (event.operation === 'recovery-complete') {
    const client = new CognitoIdentityProviderClient(options);
    const user = await recoverableIdentity(client, event.username);
    if (!user || attribute(user, 'sub') !== event.sub ||
        attribute(user, 'email')?.trim().toLowerCase() !== event.email) return { updated: false };
    try {
      await client.send(new AdminSetUserPasswordCommand({
        UserPoolId: poolId(), Username: user.Username, Password: event.password, Permanent: true,
      }));
      return { updated: true };
    } catch (error) {
      if (['InvalidPasswordException', 'PasswordHistoryPolicyViolationException'].includes(error.name))
        return { invalidPassword: true };
      if (error.name === 'UserNotFoundException') return { updated: false };
      throw error;
    }
  }
  if (event.operation === 'delete-identity') {
    if (
      typeof event.sub !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(event.sub)
    )
      throw new Error('Invalid identity');
    const client = new CognitoIdentityProviderClient(options),
      identity = await client.send(
        new ListUsersCommand({
          UserPoolId: process.env.COGNITO_USER_POOL_ID,
          Filter: `sub = "${event.sub}"`,
          Limit: 2,
        }),
      );
    if (!identity.Users?.length) return { deleted: true };
    if (identity.Users.length !== 1) throw new Error('Identity ambiguous');
    try {
      await client.send(
        new AdminDeleteUserCommand({
          UserPoolId: process.env.COGNITO_USER_POOL_ID,
          Username: identity.Users[0].Username,
        }),
      );
    } catch (e) {
      if (e.name !== 'UserNotFoundException') throw e;
    }
    return { deleted: true };
  }
  throw new Error('Unsupported operation');
}
