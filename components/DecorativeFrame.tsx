import { useState } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";
import { useAppTheme } from "./ThemeProvider";

// Reuse these slots and dimensions when a theme gets its own artwork.
const artwork = {
  side: require("../assets/images/grace-and-bloom/side.png"),
  topCorner: require("../assets/images/grace-and-bloom/top-corner.png"),
  bottomCorner: require("../assets/images/grace-and-bloom/bottom-corner.png"),
  flourish: require("../assets/images/grace-and-bloom/flourish.png"),
  smallFlourish: require("../assets/images/grace-and-bloom/small-flourish.png"),
  line: require("../assets/images/grace-and-bloom/line.png"),
  halfLine: require("../assets/images/half-line.png"),
};

export const brandCrossArtwork = require("../assets/images/grace-and-bloom/cross-plain.png");
export const illustratedCrossArtwork = require("../assets/images/grace-and-bloom/cross.png");

export const monthFlourishWidth = 22;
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

export function DecorativeFrame({ variant = "calendar" }: { variant?: "calendar" | "verse" }) {
  const { theme } = useAppTheme();
  const [height, setHeight] = useState(0);
  const inset = 2;
  // Scale the painted bounds, accounting for the transparent margin of side.png.
  const scale = height / (2069 - 16);
  const sideWidth = 724 * scale;
  const sideOffset = inset - 45 * scale;

  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={[StyleSheet.absoluteFill, { overflow: "hidden", borderRadius: theme.radius.card }]}
    >
      {variant === "calendar" ? (
        <View
          testID="calendar-artwork"
          style={[StyleSheet.absoluteFill, { top: inset, bottom: inset }]}
          onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
        >
          {height > 0 && (["left", "right"] as const).map((edge) => (
            <Image
              key={edge}
              testID={`calendar-artwork-${edge}`}
              accessible={false}
              source={artwork.side}
              resizeMode="contain"
              style={{
                position: "absolute",
                top: -16 * scale,
                [edge]: sideOffset,
                width: sideWidth,
                height: 2172 * scale,
                transform: [{ scaleX: edge === "right" ? -1 : 1 }],
              }}
            />
          ))}
        </View>
      ) : (
        <>
          <View style={{ position: "absolute", inset: 7, borderWidth: 0.7, borderColor: theme.colors.frameGold, borderRadius: theme.radius.card - 5 }} />
          <Image source={artwork.topCorner} resizeMode="contain" style={{ position: "absolute", top: 0, left: 0, width: 72, height: 72 }} />
          <Image source={artwork.bottomCorner} resizeMode="contain" style={{ position: "absolute", right: 0, bottom: 0, width: 72, height: 72 }} />
        </>
      )}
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

export function TitleFlourish({ small = false, mirrored = false }: { small?: boolean; mirrored?: boolean }) {
  return (
    <Image
      accessible={false}
      source={small ? artwork.smallFlourish : artwork.flourish}
      resizeMode="contain"
      style={{
        width: small ? monthFlourishWidth : 52,
        height: small ? monthFlourishWidth / 2 : 18,
        alignSelf: small ? "flex-end" : "center",
        marginBottom: small ? 5 : 0,
        transform: [{ rotate: small ? (mirrored ? "18deg" : "-18deg") : "0deg" }, { scaleX: mirrored ? -1 : 1 }],
      }}
    />
  );
}
