import { router } from "expo-router";
import { Linking, Text, View } from "react-native";
import privacyContact from "@/server/api/privacy-contact.json";
import { useAppTheme } from "./ThemeProvider";

const { email: contact, address, phone } = privacyContact;
const published = process.env.EXPO_PUBLIC_PRIVACY_EFFECTIVE_DATE || "December 15, 2026";

const privacySections = [
  ["Who we are", "Kim Garza operates Crimson Rhythm in the United States. This policy covers the app, our website, and support."],
  ["Account and sign-in", "We collect your email address, verification status, account and sign-in identifiers, sign-in method, and records of when you accepted the Terms. We use them to set up and secure your account, link sign-in methods, and send verification and password-reset emails. If you choose Apple or Google, we receive the email and identifiers that the provider supplies. Apple may supply a private relay address. You can also save a display name, avatar, and app preferences."],
  ["Cycle tracking, journal, and reflections", "We process the information you enter, including period and ovulation dates, bleeding and flow, cervical mucus or discharge, symptoms and mood, and optional cycle information including pregnancy, contraception, postpartum status, and breastfeeding. We process notes, journal titles and entries, and reflection entries, which may contain sensitive health information. We use this information to show your history, estimate cycle and fertility dates, provide insights, save your entries, and sync them across your devices."],
  ["Billing, support, and security", "Apple or Google processes in-app payments. We use product and purchase information, subscription state, and an app billing identifier to manage and restore access. We use a keyed identifier derived from your email and the original free-access dates to prevent repeat free trials. We receive your email and the details you send when you contact support. We use IP addresses for rate limiting public sign-up and recovery requests, and keep temporary account verification, recovery, and security records."],
  ["Age and parent consent", "We ask for age during account enrollment. We use the age to determine which steps apply and record an age bracket and the date we checked it. For children under 13, we ask for a parent or guardian’s email to send a direct notice and consent form. The parent reviews, signs, and returns the form. After review, we email an approval code for the approved account address. We use a consent reference, a protected identifier derived from the parent’s email, the notice version, and an approval date to record consent and verify future requests. We do not collect a child’s cycle or journal entries or activate the child’s app account before approval."],
  ["Children’s privacy choices", "Parents can review or delete their child’s information or withdraw consent and stop further collection by contacting support from the email used for approval and including the consent reference. We verify requests before disclosing information or taking action. We keep pending, unused consent requests for up to 14 days before routine cleanup, and keep approval evidence while needed to administer the account and document consent. We remove signed consent forms from the support mailbox within 60 days after the child’s account is closed or the parent withdraws consent, subject to an applicable deletion deadline or legal retention obligation. Temporary enrollment tickets expire after 24 hours. We use and share children’s data only as needed to provide and secure the service as described here. Children can choose which optional cycle and journal entries they add."],
  ["Service providers and storage", "Amazon Web Services provides infrastructure, cloud data storage, Amazon Cognito authentication, and Amazon SES account and support email. Apple and Google provide sign-in or process store purchases when selected. RevenueCat receives an app billing identifier and purchase information to verify subscriptions. The sign-in and billing providers do not receive cycle or journal entries. We require providers processing data on our behalf to protect it and limit its use to the services they provide. We do not sell personal information, use it for targeted advertising, or use third-party analytics SDKs. The app does not change its operation in response to browser Do Not Track signals, and we do not allow other parties to track your activity over time and across unrelated services through the app."],
  ["Device storage and sync", "iOS and Android store synchronized records and pending edits with a device-held encryption key. On the web, records are stored in browser storage restricted to the site’s origin. We use encrypted connections for cloud sync. Edits that have not synced may be lost if the app is removed or its storage is cleared."],
  ["Retention and deletion", "We keep account information and synced entries while needed to provide your account. You can edit entries or clear cycle history in the app. Support records in the application database enter routine cleanup once they are more than 90 days old. We normally keep support emails for at least 60 days and may keep them longer to resolve an issue or satisfy a legal obligation, subject to applicable deletion rights. Production automated database backups are configured for 14 days. Production manual and final RDS snapshots are managed separately and are eligible for cleanup after 30 days. Backup copies can contain deleted records until they expire or are removed."],
  ["Delete your account", "Open My Account, then Account options, then Delete account. You can also email us from your registered email with the subject Account deletion. We may verify ownership. Deletion removes active app account records and synced cycle and journal entries. We keep limited deletion records to prevent old sessions from restoring the account, and a separate keyed email identifier and original free-access dates to prevent repeated trials. These records contain no cycle or journal entries. Apple and Google subscriptions must be canceled separately through the store."],
  ["Requests and policy changes", "Email us to request access, a copy, correction or deletion, or to withdraw consent where we rely on it. To appeal a decision, reply to the decision email and ask for an appeal. We post policy updates here and give advance notice or request fresh consent when required. See the separate Consumer Health Data Privacy Policy for additional rights."],
] as const;

const healthSections = [
  ["Health information and sources", "We collect cycle dates, bleeding and flow, ovulation observations, cervical mucus or discharge, symptoms and mood, cycle profile answers about contraception, pregnancy, postpartum status or breastfeeding, and health information you choose to include in journal entries, reflections, or support requests. We collect this directly from you and from your app submissions during synchronization. The app derives cycle history, estimated period and fertility dates, and related insights from the records you enter. We associate these records with your account identifier so they belong to the right account."],
  ["Why we collect and share it", "We use health information to provide the tracking, predictions, journal, insights, storage and synchronization you request, and to respond to support requests you send us. We share it with infrastructure and email processors when needed for these purposes, including Amazon Web Services for hosting and storage, and email delivery when you include health information in a support request. We do not sell consumer health data, share it with advertising or sign-in and billing providers, or share it with corporate affiliates. We will disclose additional categories or purposes and obtain consent before using or sharing them where required by law."],
  ["Your health data rights", "Email support@crimsonrhythm.app to ask whether we collect, share or sell your consumer health data, to get a copy, to request deletion or correction, to withdraw consent and request that we stop collection or sharing, or to request a list of third parties and affiliates we shared it with and their contact information. We may verify your identity. If we deny your request, you can reply to our decision and ask us to review it. If we deny a Washington appeal, you can contact the Washington Attorney General through its consumer complaint page."],
] as const;

export function HealthPrivacyLink() {
  const { styles: g } = useAppTheme();
  return <Text accessibilityRole="link" style={g.linkText} onPress={() => router.push("/consumer-health-privacy")}>Consumer Health Data Privacy Policy</Text>;
}

export function PrivacyNotice({ health = false }: { health?: boolean }) {
  const { styles: g } = useAppTheme();
  return (
    <View style={{ gap: 14 }}>
      <Text accessibilityRole="header" style={g.heading}>{health ? "Consumer Health Data Privacy Policy" : "Privacy Policy"}</Text>
      <Text style={g.caption}>Effective {published} · Kim Garza, operating Crimson Rhythm</Text>
      <Text accessibilityRole="link" style={g.linkText} onPress={() => void Linking.openURL("mailto:" + contact)}>{contact}</Text>
      {!health && <>
        <Text style={g.body}>{address}</Text>
        <Text accessibilityRole="link" style={g.linkText} onPress={() => void Linking.openURL("tel:" + phone.replace(/[^+\d]/g, ""))}>{phone}</Text>
      </>}
      {(health ? healthSections : privacySections).map(([heading, copy]) => (
        <View key={heading} style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={g.label}>{heading}</Text>
          <Text style={g.body}>{copy}</Text>
        </View>
      ))}
      {health ? (
        <Text accessibilityRole="link" style={g.linkText} onPress={() => void Linking.openURL("https://www.atg.wa.gov/file-complaint")}>Washington Attorney General consumer complaint form</Text>
      ) : <HealthPrivacyLink />}
    </View>
  );
}
