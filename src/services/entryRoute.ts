import type { Session } from "./auth";

export function entryRoute({
  session,
  accountPending,
  termsAccepted,
}: {
  session: Pick<Session, "namePromptPending"> | null;
  accountPending: boolean;
  termsAccepted: boolean;
}) {
  if (!session) return "welcome";
  if (accountPending) return "account-check";
  if (!termsAccepted) return "terms-consent";
  if (session.namePromptPending) return "preferred-name";
  return "subscribe";
}
