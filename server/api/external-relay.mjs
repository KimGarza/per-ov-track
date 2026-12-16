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
import privacyContact from './privacy-contact.json' with { type: 'json' };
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
  if (event.operation === 'parent-consent-email') {
    const { email, reference, approvalCode } = event;
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof reference !== 'string' || !/^[\da-f-]{36}$/i.test(reference) ||
        (approvalCode !== undefined && (typeof approvalCode !== 'string' || !/^[\da-f-]{36}\.[\da-f]{32}$/i.test(approvalCode))))
      throw new Error('Invalid parent consent email');
    const message = approvalCode ? [
      'Your signed consent form was reviewed. Give this code to your child to finish creating the approved account:',
      approvalCode,
      'Use the code within 14 days to activate the account you approved. After activation, the code can be used to confirm your approval for Google or Apple sign-in to that same account. Keep this reference for requests about your child’s information: ' + reference,
    ] : [
      'A child asked to create a Crimson Rhythm account. Kim Garza operates Crimson Rhythm. Your email is used to send this notice and, if you approve, to verify your authority for future privacy requests.',
      [privacyContact.address, privacyContact.phone, privacyContact.email].join(' · '),
      'With your consent, we collect the child’s email and sign-in identifiers, age bracket, optional reproductive health logs and predictions, journal and reflection entries, preferences, and any support messages they send. We use these to secure the account, provide tracking and predictions, and sync across devices. AWS hosts the app and handles authentication and email. Apple or Google handles sign-in or purchases when selected, and RevenueCat checks subscriptions using a billing identifier and purchase information. We do not send cycle or journal entries to the sign-in or billing providers.',
      'Privacy policy: ' + process.env.PARENT_PRIVACY_URL,
      'To approve, print the statement below, fill it in and sign it by hand, then email a scan or photo of the signed form from this address to support@crimsonrhythm.app. Do not include a government ID, password, date of birth, or health records.',
      'Consent request reference: ' + reference,
      'I am the parent or legal guardian of the child covered by this request. I read the notice and consent to Crimson Rhythm collecting and using my child’s information as described, including sharing with providers necessary to operate the features I choose.',
      'Parent or legal guardian name: ____________________',
      'Email address the child will use to sign in: ____________________',
      'Parent signature and date: ____________________',
      'You can refuse consent by ignoring this message. Unapproved online requests expire after 14 days. If you approve, contact support@crimsonrhythm.app from this address using the reference above to review or delete the child’s information or withdraw consent and stop further collection.',
    ];
    await new SESv2Client(options).send(new SendEmailCommand({
      FromEmailAddress: process.env.SUPPORT_SENDER_EMAIL,
      Destination: { ToAddresses: [email] },
      Content: { Simple: {
        Subject: { Data: approvalCode ? 'Crimson Rhythm parent approval code' : 'Crimson Rhythm notice and parent consent form' },
        Body: { Text: { Data: message.filter(Boolean).join('\n\n') } },
      } },
    }));
    return { sent: true };
  }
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
          Subject: { Data: event.purpose === 'signup' ? 'Crimson Rhythm sign-up verification code' : 'Crimson Rhythm password reset code' },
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
    }));
    const subjects = (page.Users ?? []).map(user => user.Attributes?.find(item => item.Name === 'sub')?.Value);
    if (subjects.some(sub => !sub)) throw new Error('Cognito profile is missing its subject');
    return { subjects, next: page.PaginationToken ?? null };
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
