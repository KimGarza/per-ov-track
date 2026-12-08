import { Image, View } from "react-native";
import { useAppTheme } from "./ThemeProvider";
import { illustratedCrossArtwork, DecorativeFrame } from "./DecorativeFrame";
export function IllustrationPlaceholder({
  faint = false,
}: {
  faint?: boolean;
}) {
  const { theme, styles: g } = useAppTheme();
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[g.card, {
        height: 180,
        padding: 0,
        backgroundColor: theme.colors.calendarSurface,
        opacity: faint ? 0.24 : 1,
      }]}
    >
      <DecorativeFrame variant="verse" />
      <Image
        source={illustratedCrossArtwork}
        resizeMode="contain"
        style={{ height: "100%", width: "100%" }}
      />
    </View>
  );
}
