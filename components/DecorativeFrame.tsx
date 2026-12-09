import { useState } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";
import { useAppTheme } from "./ThemeProvider";

// Reuse these slots and dimensions when a theme gets its own artwork.
const artwork = {
  flourish: require("../assets/images/grace-and-bloom/flourish.png"),
  smallFlourish: require("../assets/images/grace-and-bloom/small-flourish.png"),
  line: require("../assets/images/grace-and-bloom/line.png"),
  halfLine: require("../assets/images/grace-and-bloom/half-line.png"),
};

export const brandCrossArtwork = require("../assets/images/grace-and-bloom/cross-plain.png");
export const verseCornerArtwork = require("../assets/images/grace-and-bloom/corner-curls.png");
export const verseLilyArtwork = require("../assets/images/grace-and-bloom/large-lily.png");
export const openBibleArtwork = require("../assets/images/grace-and-bloom/open-Bible.png");
export const chapelArtwork = require("../assets/images/grace-and-bloom/chapel.png");

export const monthFlourishWidth = { compact: 26, regular: 42 };

const edgeFade = 18;
const cardEdges = [
  { direction: "180deg", style: { top: 0, left: 0, right: 0, height: edgeFade } },
  { direction: "0deg", style: { bottom: 0, left: 0, right: 0, height: edgeFade } },
  { direction: "90deg", style: { top: 0, bottom: 0, left: 0, width: edgeFade } },
  { direction: "270deg", style: { top: 0, bottom: 0, right: 0, width: edgeFade } },
] as const;

export function CardContour() {
  const { theme, styles: g } = useAppTheme();
  const color = theme.colors.calendarEdge;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[StyleSheet.absoluteFill, { borderRadius: theme.radius.card, overflow: "hidden" }]}
    >
      {cardEdges.map(({ direction, style }) => {
        const gradient = `linear-gradient(${direction}, ${color}60, ${color}00)`;
        return <View key={direction} style={{
          position: "absolute",
          ...style,
          ...(Platform.OS === "web" ? { backgroundImage: gradient } : { experimental_backgroundImage: gradient }),
        }} />;
      })}
      <View testID="card-contour" style={g.cardContour} />
    </View>
  );
}

export function OrnamentalDivider({ half = false }: { half?: boolean }) {
  const { theme } = useAppTheme();
  const [width, setWidth] = useState(0);
  const scale = half ? width / 2172 : width / 2164;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={{
        overflow: "hidden",
        justifyContent: "center",
        height: Math.max(half ? 12 : 16, Math.ceil((half ? 130 : 72) * scale)),
        ...(half ? { flex: 1, minWidth: 36 } : { marginHorizontal: theme.spacing.md }),
      }}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
    >
      {width > 0 && (
        <Image
          source={half ? artwork.halfLine : artwork.line}
          resizeMode="contain"
          style={{
            width,
            height: scale * (half ? 724 : 727),
            alignSelf: "center",
            flexShrink: 0,
            transform: [{ translateY: (half ? 22 : 5) * scale }],
          }}
        />
      )}
    </View>
  );
}

export function TitleFlourish({ small = false, mirrored = false, compact = false }: { small?: boolean; mirrored?: boolean; compact?: boolean }) {
  if (small) {
    return (
      <View accessible={false} style={{ width: compact ? monthFlourishWidth.compact : monthFlourishWidth.regular, height: compact ? 20 : 30, alignSelf: "flex-end", alignItems: "center", justifyContent: "center" }}>
        <Image
          accessible={false}
          source={artwork.smallFlourish}
          resizeMode="contain"
          style={{ width: compact ? 38 : 62, height: compact ? 20 : 31, transform: [{ rotate: mirrored ? "-12deg" : "12deg" }, { scaleX: mirrored ? 1 : -1 }] }}
        />
      </View>
    );
  }
  return <Image accessible={false} source={artwork.flourish} resizeMode="contain" style={{ width: 52, height: 18, alignSelf: "center" }} />;
}
