import { Link } from "expo-router";
import { Linking, ScrollView, View } from "react-native";
import { ActionButton } from "@/components/ActionButton";
import { SurfacePage } from "@/components/SurfacePage";
import { Text } from "@/components/Themed";
import { useAppTheme } from "@/components/ThemeProvider";

export default function DeleteDataScreen() {
  const { styles: g } = useAppTheme();

  return (
    <SurfacePage>
      <ScrollView contentContainerStyle={g.content}>
        <Text accessibilityRole="header" style={g.heading}>Delete your Crimson Rhythm data</Text>
        <View style={g.stack}>
          <Text accessibilityRole="header" style={g.sectionHeading}>Request data deletion and keep your account</Text>
          <Text style={g.body}>
            Email support@crimsonrhythm.app from the email address linked to your account.
            Tell us which records or dates you want deleted and that you want to keep your account.
            We’ll verify ownership before processing the request. Keep passwords and health details
            out of your message. You can make this request without opening the app or signing in.
          </Text>
          <ActionButton onPress={() => {
            void Linking.openURL("mailto:support@crimsonrhythm.app?subject=Delete%20my%20Crimson%20Rhythm%20data");
          }}>
            Email a data deletion request
          </ActionButton>
        </View>
        <View style={g.stack}>
          <Text accessibilityRole="header" style={g.sectionHeading}>Clear cycle and tracking data</Text>
          <Text style={g.body}>
            Open Cycle Settings from the sidebar or Cycle data above the calendar. Under Clear cycle
            data, choose the current cycle, selected months, or all cycle data. Choose Clear only
            cycle data to remove cycle logs, or Clear all tracking data to also remove notes and
            daily reflections for those dates. Your account and records outside your selection stay in place.
          </Text>
        </View>
        <View style={g.stack}>
          <Text accessibilityRole="header" style={g.sectionHeading}>Delete a pregnancy report</Text>
          <Text style={g.body}>
            Open Pregnancy tracking from the calendar. For an active report, choose Delete report,
            then choose Delete report again when asked whether to close or delete it. For a saved
            report, choose View history, open the report, and confirm Delete report. This removes
            the report and its logged entries. Clearing an entry from the calendar can leave its
            report in the tracker.
          </Text>
        </View>
        <View style={g.stack}>
          <Text accessibilityRole="header" style={g.sectionHeading}>Delete your account</Text>
          <Text style={g.body}>
            Open the sidebar, then My Account, Account Options, and Delete account. On the deletion
            page, acknowledge that deletion is permanent, verify the code sent to your email, and
            confirm deletion. If you can’t sign in, use the email request on the account deletion page.
          </Text>
          <Link href="/delete-account" style={[g.label, { textDecorationLine: "underline" }]}>
            Open the account deletion page
          </Link>
          <Text style={g.body}>
            Account deletion removes the account, cycle and journal records, and support messages
            stored in the app database. Limited keyed records may be kept to prevent repeat trials
            or refund abuse. Delivered support emails and backups are handled separately.
          </Text>
        </View>
      </ScrollView>
    </SurfacePage>
  );
}
