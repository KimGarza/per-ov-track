import { Image, View } from "react-native";
import { useAppTheme } from "./ThemeProvider";
import { DecorativeFrame } from "./DecorativeFrame";
export function IllustrationPlaceholder({
  faint = false,
}: {
  faint?: boolean;
}) {
  const { theme } = useAppTheme();
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={{
        height: 180,
        overflow: "hidden",
        borderRadius: theme.radius.card,
        backgroundColor: theme.colors.calendarSurface,
        opacity: faint ? 0.24 : 1,
      }}
    >
      <DecorativeFrame variant="verse" />
      <Image
        source={require("../assets/images/cross_xparent.png")}
        resizeMode="contain"
        style={{ height: "100%", width: "100%" }}
      />
    </View>
  );
}
