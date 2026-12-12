import { useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { ActionButton } from "@/components/ActionButton";
import { Text } from "@/components/Themed";
import { useAppTheme } from "@/components/ThemeProvider";
import { Stack, Redirect } from "expo-router";
import { checkApiHealth, getApiBaseUrl } from "@/src/services/api";

export default function CloudCheckScreen() {
  const { theme, styles: g } = useAppTheme();
  const [state, setState] = useState<
    "idle" | "loading" | "success" | "failure"
  >("idle");
  const [detail, setDetail] = useState("");
  async function run() {
    setState("loading");
    setDetail("");
    try {
      const result = await checkApiHealth();
      if (result.status !== "ok") throw new Error("Unexpected health response");
      setDetail("API Gateway and Lambda responded successfully.");
      setState("success");
    } catch (error) {
      setDetail(error instanceof Error ? error.message : "Connection failed");
      setState("failure");
    }
  }
  if (!__DEV__) return <Redirect href="/" />;
  return (
    <ScrollView style={g.screen} contentContainerStyle={[g.content, g.stack]}>
      <Stack.Screen options={{ title: "Cloud connection test" }} />
      <Text style={g.sectionHeading}>
        Crimson Rhythm cloud connection
      </Text>
      <Text selectable style={g.body}>API: {getApiBaseUrl() ?? "Not configured"}</Text>
      <ActionButton
        variant="primary"
        onPress={() => {
          void run();
        }}
        disabled={state === "loading"}
      >
        Check API connection
      </ActionButton>
      {state === "loading" && (
        <ActivityIndicator color={theme.colors.primaryAction} accessibilityLabel="Checking connection" />
      )}
      {state !== "idle" && state !== "loading" && (
        <View>
          <Text style={state === "failure" ? g.errorText : g.label}>
            {state === "success" ? "Connected" : "Not connected"}
          </Text>
          <Text style={g.body}>{detail}</Text>
        </View>
      )}
      <Text style={g.caption}>
        This checks API Gateway → Lambda only. It does not access PostgreSQL or
        send personal data.
      </Text>
    </ScrollView>
  );
}
