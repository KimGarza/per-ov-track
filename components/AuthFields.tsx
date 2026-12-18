import { useState, type ReactNode } from "react";
import { Pressable, TextInput, View } from "react-native";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export function AuthField({
  label,
  value,
  onChange,
  password = false,
  error,
  code = false,
  disabled = false,
  onSubmit,
  showErrorText = true,
  onFocus,
  onBlur,
  name = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  password?: boolean;
  error?: string;
  code?: boolean;
  disabled?: boolean;
  onSubmit?: () => void;
  showErrorText?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  name?: boolean;
}) {
  const { styles: g, theme } = useAppTheme();
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={g.label}>{label}</Text>
      <View
        style={[
          g.fieldFrame,
          focused && g.fieldFocused,
          !!error && g.fieldError,
        ]}
      >
        <TextInput
          testID="themed-auth-input"
          accessibilityLabel={label}
          accessibilityHint={error}
          value={value}
          onChangeText={onChange}
          editable={!disabled}
          onFocus={() => { setFocused(true); onFocus?.(); }}
          onBlur={() => { setFocused(false); onBlur?.(); }}
          secureTextEntry={password && !visible}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={
            code ? "number-pad" : password || name ? "default" : "email-address"
          }
          autoComplete={
            code
              ? "one-time-code"
              : password
                ? label.includes("Confirm") ||
                  label.includes("New") ||
                  label === "Create password"
                  ? "new-password"
                  : "current-password"
                : name ? "name" : "email"
          }
          onSubmitEditing={onSubmit}
          returnKeyType={onSubmit ? "done" : "next"}
          maxLength={code ? 8 : password ? 256 : name ? 80 : 254}
          placeholderTextColor={theme.colors.placeholder}
          style={g.fieldInput}
        />
        {password && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
            accessibilityState={{ expanded: visible }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            disabled={disabled}
            onPress={() => setVisible(!visible)}
            style={g.fieldAccessory}
          >
            <Text style={g.caption}>{visible ? "Hide" : "Show"}</Text>
          </Pressable>
        )}
      </View>
      {!!error && showErrorText && (
        <Text accessibilityRole="alert" style={g.errorText}>
          {error}
        </Text>
      )}
    </View>
  );
}
export function AuthErrorNotice({ children }: { children: ReactNode }) {
  const { styles: g, theme } = useAppTheme();
  const color = theme.colors.danger;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{
      borderColor: color, borderWidth: 1, borderRadius: theme.radius.sm,
      paddingHorizontal: 10, paddingVertical: 7, flexDirection: "row", alignItems: "center", gap: 9,
    }}>
      <View aria-hidden style={{
        borderWidth: 1, borderColor: color, borderRadius: 8, width: 16, height: 16,
        alignItems: "center", justifyContent: "center",
      }}>
        <Text style={{ color, fontSize: 11, lineHeight: 13, fontWeight: "700" }}>!</Text>
      </View>
      <View style={{ alignSelf: "stretch", width: 1, backgroundColor: color, opacity: 0.45 }} />
      <Text style={[g.errorText, { flex: 1 }]}>{children}</Text>
    </View>
  );
}

