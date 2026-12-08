import { Image, View } from "react-native";
import { CardContour, chapelArtwork } from "./DecorativeFrame";
import { useAppTheme } from "./ThemeProvider";

export function ChapelArtworkCard() {
  const { theme, styles: g } = useAppTheme();
  const artworkInset = theme.frame.inset + 2;
  return (
    <View pointerEvents="none" accessible={false} style={[g.card, g.framedCard, { padding: artworkInset }]}>
      <CardContour />
      <Image
        accessible={false}
        source={chapelArtwork}
        resizeMode="contain"
        style={{ width: "100%", aspectRatio: 3, borderRadius: theme.radius.card - artworkInset }}
      />
    </View>
  );
}
