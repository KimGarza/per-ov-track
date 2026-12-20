import { Text } from "./Themed";
import { ActionButton } from "./ActionButton";
import { useAppTheme } from "./ThemeProvider";
import { billingStores, openStoreBilling, storeLabel } from "@/src/services/billingStoreLinks";
import type { AccessStatus } from "@/src/services/subscriptionAccess";
import { useState } from "react";

export function StoreBillingActions({ access, deletion = false, disabled = false }: {
  access: AccessStatus | null; deletion?: boolean; disabled?: boolean;
}) {
  const { styles: g } = useAppTheme();
  const [error, setError] = useState("");
  const known = access?.billingStore;
  const stores = known ? [known] : billingStores;
  const open = (store: typeof stores[number], action: "manage" | "refund") => {
    setError("");
    void openStoreBilling(store, action).catch(() => setError("Could not open the store. Try opening your store account directly."));
  };
  return <>
    {deletion && <Text style={g.caption}>
      {known === "play_store" ? "Google Play renewal cancellation will be requested automatically when you delete your account. Check your store to confirm."
        : known === "app_store" ? "Cancel renewal with Apple before deleting your account to avoid further charges. You can still delete your account immediately."
        : "If you subscribed, check the store where you purchased. Google Play renewal cancellation is requested automatically on deletion; Apple renewal must be canceled with Apple."}
    </Text>}
    {!deletion && access?.subscriptionActive && <Text style={g.caption}>
      {access.renewalCanceled ? "Renewal canceled. Access continues until your paid period ends."
        : "Cancel renewal anytime. Access continues until your paid period ends unless the store refunds or revokes it."}
    </Text>}
    {stores.map(store => <ActionButton key={store + "-manage"} disabled={disabled}
      onPress={() => open(store, "manage")}>
      {known ? "Manage or cancel subscription" : "Manage or cancel " + storeLabel(store) + " subscription"}
    </ActionButton>)}
    <Text style={g.caption}>
      {access?.refundPolicyLimited
        ? "Three verified refunds in 12 months: your discretionary Crimson Rhythm refund window is no longer available. You can still use the store's refund process."
        : access?.refundWindowOpen && Date.parse(access.refundWindowEndsAt ?? "") >= Date.now()
          ? "Your latest payment is within the 48-hour refund window. Cancel renewal and request a refund through your store."
          : "Refund requests for the latest monthly or annual payment are intended for the first 48 hours. After that, cancellation stops renewal, without a promised refund."}
      {" "}The store determines refund eligibility.
    </Text>
    {stores.map(store => <ActionButton key={store + "-refund"} variant="quiet" disabled={disabled}
      onPress={() => open(store, "refund")}>
      {known ? "Request refund from " + storeLabel(store) : storeLabel(store) + " refund requests"}
    </ActionButton>)}
    {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
  </>;
}
