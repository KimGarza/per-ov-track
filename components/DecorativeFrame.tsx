import { useState } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";
import { useAppTheme } from "./ThemeProvider";

// Reuse these slots and dimensions when a theme gets its own artwork.
const artwork = {
  side: require("../assets/images/grace-and-bloom/side.png"),
  flourish: require("../assets/images/grace-and-bloom/flourish.png"),
  smallFlourish: require("../assets/images/grace-and-bloom/small-flourish.png"),
  line: require("../assets/images/grace-and-bloom/line.png"),
  halfLine: require("../assets/images/grace-and-bloom/half-line.png"),
};

export const brandCrossArtwork = require("../assets/images/grace-and-bloom/cross-plain.png");
export const verseLilyArtwork = require("../assets/images/grace-and-bloom/large-lily.png");
export const openBibleArtwork = require("../assets/images/open-Bible.png");
export const chapelArtwork = require("../assets/images/grace-and-bloom/chapel.png");

export const monthFlourishWidth = { compact: 23, regular: 38 };
const railInset = 2;
// Painted bounds of the rail, excluding the transparent canvas.
const railPaint = { left: 45, top: 16, right: 259, bottom: 2069 };
const railHeight = railPaint.bottom - railPaint.top;
export const calendarRailClearance = (height: number) =>
  Math.ceil(railInset + (railPaint.right - railPaint.left) * Math.max(0, height - railInset * 2) / railHeight);

const edgeFade = 18;
const calendarEdges = [
  { direction: "180deg", style: { top: 0, left: 0, right: 0, height: edgeFade } },
  { direction: "0deg", style: { bottom: 0, left: 0, right: 0, height: edgeFade } },
  { direction: "90deg", style: { top: 0, bottom: 0, left: 0, width: edgeFade } },
  { direction: "270deg", style: { top: 0, bottom: 0, right: 0, width: edgeFade } },
] as const;

export function CalendarEdgeGradient() {
  const { theme } = useAppTheme();
  const color = theme.colors.calendarEdge;
  return (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { borderRadius: theme.radius.card, overflow: "hidden" }]}>
      {calendarEdges.map(({ direction, style }) => {
        const gradient = `linear-gradient(${direction}, ${color}60, ${color}00)`;
        return <View key={direction} style={{
          position: "absolute",
          ...style,
          ...(Platform.OS === "web" ? { backgroundImage: gradient } : { experimental_backgroundImage: gradient }),
        }} />;
      })}
    </View>
  );
}

export function CardContour() {
  const { theme, styles: g } = useAppTheme();
  const { calendarInterior, calendarSurface } = theme.colors;
  const gradient = `linear-gradient(155deg, ${calendarSurface}, ${calendarInterior})`;
  const gradientStyle = Platform.OS === "web" ? { backgroundImage: gradient } : { experimental_backgroundImage: gradient };
  return (
    <View
      pointerEvents="none"
      accessible={false}
      testID="card-contour"
      style={[g.cardContour, gradientStyle]}
    />
  );
}

export function CalendarSideArtwork({ onHeight }: { onHeight: (height: number) => void }) {
  const { theme } = useAppTheme();
  const [height, setHeight] = useState(0);
  const scale = Math.max(0, height - railInset * 2) / railHeight;
  const sideOffset = railInset - railPaint.left * scale;

  return (
    <View
      pointerEvents="none"
      accessible={false}
      testID="calendar-artwork"
      style={[StyleSheet.absoluteFill, { overflow: "hidden", borderRadius: theme.radius.card }]}
      onLayout={({ nativeEvent }) => {
        setHeight(nativeEvent.layout.height);
        onHeight(nativeEvent.layout.height);
      }}
    >
      {scale > 0 && (["left", "right"] as const).map((edge) => (
        <Image
          key={edge}
          testID={`calendar-artwork-${edge}`}
          accessible={false}
          source={artwork.side}
          resizeMode="contain"
          style={{
            position: "absolute",
            top: railInset - railPaint.top * scale,
            [edge]: sideOffset,
            width: 724 * scale,
            height: 2172 * scale,
            transform: [{ scaleX: edge === "right" ? -1 : 1 }],
          }}
        />
      ))}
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
          style={{ width: compact ? 33 : 56, height: compact ? 17 : 28, transform: [{ rotate: mirrored ? "-12deg" : "12deg" }, { scaleX: mirrored ? -1 : 1 }] }}
        />
      </View>
    );
  }
  return <Image accessible={false} source={artwork.flourish} resizeMode="contain" style={{ width: 52, height: 18, alignSelf: "center" }} />;
}
