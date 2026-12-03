# Unified synchronization and release gap implementation

## Scope and invariants

All calendar/journal/reflection entries, cycle settings, themes and avatars use one client engine and `/sync` server protocol. Authentication, billing verification and destructive resets are online operations. Native devices cache a signed offline grant for at most 24 hours, capped by the verified subscription/free deadline. Browser authentication remains memory-only; persistent offline grants are deliberately native-only. Revocation while disconnected is necessarily delayed until the grant expires. No claim of tamper-proof operation on modified devices is made.

Native persistence uses a single encrypted account envelope in SQLite (atomic SQL statement, WAL), with an AES-GCM key held in SecureStore. Browser persistence uses IndexedDB transactions and Web Locks. The envelope contains server documents, outbox, conflicts, download cursor, reset generation and pending reset intent. Data and queue commit together. Network operations and local updates serialize per account; browser tabs also share a Web Lock. Late responses from a previous account cannot populate the new account's UI.

Each operation has a unique ID, version, account-scoped entity key, base value/revision, device ID, generation and timestamp. Server receipts fingerprint canonical payloads. A receipt is not a download cursor. The server change feed uses a unique per-account sequence with a fixed download boundary. Page application and cursor advancement are persisted together. Independent field changes merge; settings remain one coupled group. Conflicts preserve local and cloud versions and pause only that entity.

Bulk reset requires a fresh synchronization and explicit confirmation in the existing Clear Cycle Data screen. A durable reset ID allows retry after lost responses. Server revision checks force re-confirmation if another device changed records before reset acceptance. Reset history invalidates queued writes in affected ranges and safely rebases unaffected operations. Tombstones and scrubbed historical payloads prevent restoring deleted content. Legacy write routes reject migrated accounts; old apps must update.

## Migration and retention

Migration imports account-specific local data, pending legacy deletions, settings and themes into one transaction, then removes plaintext legacy cycle storage. Legacy source records stay intact if migration fails. Server initialization imports existing cloud days/settings/preferences/avatar under its account lock. Initial migration can surface conflicts rather than guessing which old device is authoritative.

Queued edits and conflicts have no silent age-based expiry. Sync receipts and replay payloads are compacted after 90 days by scheduled maintenance. Current documents and reset metadata remain. Older clients receive SNAPSHOT_REQUIRED, stage a paginated snapshot durably, swap it atomically, and then pull changes after its starting boundary. Pending edits remain preserved; bases older than retained history require conflict review rather than guessing. Deleted content is scrubbed from document history and receipts. Support DB records have a 90-day retention limit. Delivered mailbox copies and RDS backup lifecycle require operator configuration outside the app; the policy expressly identifies them separately.

Account deletion uses a durable intent: disable the account, delete Cognito identity through the IAM relay, then remove account/support records. Scheduled maintenance retries incomplete deletion. Client cache removal follows server confirmation. Sign-out preserves account-scoped pending edits and clears cached offline authorization.

## Infrastructure

Existing deployment workflow only. EAS dev branch remains excluded; simulator build remains manual. No EAS build or submission is requested by this change.

The VPC backend has no NAT/public egress. Add a Lambda interface endpoint in the existing secrets-endpoint stack and an IAM-only, non-VPC relay with no database permissions for SES, Cognito deletion and RevenueCat. The private API may invoke only this relay. A five-minute EventBridge rule invokes maintenance for support outbox delivery and deletion retries. SES delivery is at-least-once if an external acknowledgment is lost; support submission IDs prevent duplicate request records, but no exactly-once email-delivery claim is made. Each interface endpoint incurs AWS hourly/data charges.

CloudFormation deployment-role grants may need to cover EventBridge rule/target operations, the named `crimrhyth-<env>-external-relay-role`, its PassRole permission, the relay Lambda, Lambda invocation policy management and the added interface endpoint. Preserve existing IAM policies; do not replace them. SES identity/recipient sandbox restrictions and RevenueCat configuration still apply.

## Release configuration still required

- Set `EXPO_PUBLIC_LEGAL_OWNER` to the actual legal operator and `EXPO_PUBLIC_MINIMUM_AGE` to the chosen audience before store release. No legal entity or age is invented by this implementation.
- Review policy/terms against actual operating practices and applicable law. These pages are implementation drafts, not a certification of legal compliance.
- Host the exported public `/privacy`, `/terms`, and `/delete-account` pages at real HTTPS URLs and enter them in store metadata. Code routes do not publish a website by themselves.
- Complete Apple privacy, Google Data safety/health declarations, mailbox/backup retention and actual store purchase/refund/restore tests.
- A future native build is required for the newly included native modules. EAS stays paused as requested.

## Manual acceptance tests

Use a dev account and two independent devices/browser profiles. Verify ordinary online edits, offline edits surviving process termination, different-day edits on both devices, independent fields on the same day, conflicting same-field edits, local/remote conflict choices, single-day deletion versus edit, partial/full resets across multiple offline devices, repeated resets, pending reset lost responses, token expiry, sign-out/account switch, offline grant deadline and clock rollback, no subscription extension, and more than 200 downloaded records. Validate accessibility with screen readers/larger text and real iOS/Android purchases separately.

Privacy & Data exposes pending counts, last successful sync, conflicts, and manual retry; development additionally shows cursor/generation diagnostics. Export includes cloud records when reachable and identifies partial device-only exports, including pending/conflicting data. No credentials are exported.

## December 3 revision

Network reconciliation now holds a separate worker lock; only short atomic local transactions hold the record-store lock. Newer local edits can complete during network waits. In-flight operation IDs remain immutable and later edits are reconciled against their acknowledgments. Drafts are local-only members of the account envelope. Reset generations also invalidate affected drafts. See CYCLE_ONBOARDING_REPAIR_CHECKLIST.md for the implemented onboarding/cycle rules, workflow pause and remaining device/store release checks.


## Superseded user conflict workflow

The conflict-choice/export UI and whole-settings conflict handling described above are superseded by CALENDAR_SYNC_REPAIR.md. Reconciliation is automatic, with private recovery copies, authoritative clearing, shared semantic rules and atomic related-operation batches. Native storage now writes encrypted partitions.
