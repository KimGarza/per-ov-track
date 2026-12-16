# Parent consent operations

Crimson Rhythm uses a signed form returned to the support inbox. A parent or legal guardian receives the direct notice before the child’s app account is activated. Form review is an operator action. A confirmation email or unchecked attestation alone does not approve an account.

## Review and approve

1. Confirm the form is signed and dated. Verify that the sender controls the parent email on the request, check the consent reference, and check the email the parent approved for the child's account. Follow up with the parent if their authority or intent is unclear. Never ask for the child's password, date of birth, or health history. Keep the signed form in the restricted support mailbox.
2. Invoke the API Lambda directly using an authorized AWS role. Use `approve-parent-consent` as `internalOperation` and provide `reference`, `parentEmail`, `accountEmail`, `noticeVersion` set to `2026-12-15`, and `signedFormReviewed` set to true. The service sends the approval code to the verified parent address. If sending fails after approval is recorded, rerun the same review input to resend the same code.
3. The parent gives the code to the child. Initial approval expires after 14 days if unused. After enrollment, the code is tied to the approved account and can be used for Google or Apple sign-in to that account. If the provider returns a different email, review a request for that email before allowing sign-in. In particular, Apple's relay address can differ from the expected email.

## Access, withdrawal, and deletion

Verify the request through the recorded parent address and consent reference before accessing records. Use direct IAM invocation with the appropriate operation below and supply `reference`, `parentEmail`, and `parentVerified: true` after verification.

- `export-child-account` retrieves a page of data. Continue with the returned `nextCursor` when present. Deliver the result privately to the verified parent and remove temporary export files.
- `delete-child-account` closes access and queues account and synced-data deletion. Use this for a verified request to delete or withdraw consent and stop ongoing collection. Check that deletion completes, address support mailbox or external copies covered by the request, and reply to the verified parent.

Pending approval requests and temporary enrollment tickets expire and are purged by scheduled maintenance. Maintain approval evidence only while needed to administer or document consent. Delete signed forms from the support mailbox within 60 days of account closure or withdrawal, earlier if required by a deletion request, and keep them longer only if a legal retention obligation requires it. Review the provider terms and use the production deletion and backup procedures when responding to deletion requests. If a backup is restored, reapply deletion requests made after the backup before reopening access.

## Release sequencing

Use dev and synthetic test accounts first. Confirm migration `025_age_enrollment.sql` is applied before using the new sign-up flow. A deployment that updates Cognito before the API and schema can briefly reject new native sign-ups. Returning sessions, email sign-in, and normal password-reset operations use the existing Cognito flows. Existing app accounts have no mandatory age migration. Test returning Google and Apple accounts, the native verification/resend flow, the signed-form workflow end to end, and parent access and deletion, before promoting a build.

Keep the public privacy and consumer health data pages reachable without authentication. Set the policy effective date to the public release date through `EXPO_PUBLIC_PRIVACY_EFFECTIVE_DATE`. Verify the privacy URL in parent mail and the mailbox that handles signed consent. Publish the privacy URL in the stores and ensure the operator contact values in `server/api/privacy-contact.json` remain current.

Google and Apple still authenticate through the existing Cognito hosted provider flow. The app asks for age and obtains any required parent approval before redirecting. The authenticated API validates the enrollment and the provider-verified email before provisioning a Crimson Rhythm account. Cognito can hold a provider identity after OAuth authentication even when app provisioning did not complete.
