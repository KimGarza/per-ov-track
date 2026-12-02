import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import {
  CognitoIdentityProviderClient,
  ListUsersCommand,
  AdminDeleteUserCommand,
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
