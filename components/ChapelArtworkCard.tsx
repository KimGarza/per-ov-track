import { Image, View } from "react-native";
import { CardContour, cathedralChapelArtwork, chapelArtwork, gothicChapelArtwork } from "./DecorativeFrame";
import { useAppTheme } from "./ThemeProvider";

export function ChapelArtworkCard({ width }: { width: number }) {
  const { name, theme, styles: g } = useAppTheme();
  const source = name === "sanctuary" ? gothicChapelArtwork : name === "burgundy" ? cathedralChapelArtwork : chapelArtwork;
  const artworkInset = theme.frame.inset + 2;
  const imageWidth = width - artworkInset * 2;
  return (
    <View pointerEvents="none" accessible={false} style={[g.card, g.framedCard, { padding: artworkInset }]}>
      <CardContour />
      <View style={{ width: imageWidth, height: Math.round(imageWidth / 3), borderRadius: theme.radius.card - artworkInset, overflow: "hidden" }}>
        <Image
          accessible={false}
          source={source}
          resizeMode="cover"
          style={{ position: "absolute", width: "108%", height: "114%", left: "-4%", top: "-7%" }}
        />
      </View>
    </View>
  );
}
