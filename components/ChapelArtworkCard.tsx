import { Image, View } from "react-native";
import { cathedralChapelArtwork, chapelArtwork, gothicChapelArtwork } from "./DecorativeFrame";
import { useAppTheme } from "./ThemeProvider";

export function ChapelArtworkCard({ width }: { width: number }) {
  const { name, theme, styles: g } = useAppTheme();
  const source = name === "sanctuary" ? gothicChapelArtwork : name === "burgundy" ? cathedralChapelArtwork : chapelArtwork;
  return (
    <View accessible={false} style={[{ pointerEvents: "none" }, g.card, { backgroundColor: theme.colors.calendarInterior, padding: 0, height: Math.round(width / 3), overflow: "hidden" }]}>
      <Image
        accessible={false}
        source={source}
        resizeMode="cover"
        style={{
          position: "absolute", width: "108%", height: "114%", left: "-4%", top: "-7%",
          transform: name === "grace" ? [{ scale: 1.045 }] : undefined,
        }}
      />
    </View>
  );
}
