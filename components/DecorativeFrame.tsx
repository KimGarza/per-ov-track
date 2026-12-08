import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { useAppTheme } from "./ThemeProvider";

// Reuse these slots and dimensions when a theme gets its own artwork.
const artwork = {
  side: require("../assets/images/grace-and-bloom/side.png"),
  topCorner: require("../assets/images/grace-and-bloom/top-corner.png"),
  bottomCorner: require("../assets/images/grace-and-bloom/bottom-corner.png"),
  flourish: require("../assets/images/grace-and-bloom/flourish.png"),
  smallFlourish: require("../assets/images/grace-and-bloom/small-flourish.png"),
  line: require("../assets/images/grace-and-bloom/line.png"),
};

export const brandCrossArtwork = require("../assets/images/grace-and-bloom/cross.png");

export function DecorativeFrame({ variant = "calendar" }: { variant?: "calendar" | "verse" }) {
  const { theme } = useAppTheme();
  const [height, setHeight] = useState(0);
  const inset = 5;
  const sideWidth = height / 3; // The side artwork is 724 × 2172.
  const sideOffset = inset - sideWidth * (33 / 724); // Align the painted edge past its transparent margin.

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
                top: 0,
                [edge]: sideOffset,
                width: sideWidth,
                height,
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

export function OrnamentalDivider() {
  const { theme } = useAppTheme();
  const [width, setWidth] = useState(0);
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={{ overflow: "hidden", justifyContent: "center", height: Math.max(18, Math.ceil(width * 128 / 2163)), marginHorizontal: theme.spacing.md }}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
    >
      {width > 0 && (
        <Image
          source={artwork.line}
          resizeMode="contain"
          style={{ width, height: width * 727 / 2163, alignSelf: "center", flexShrink: 0, transform: [{ translateY: width * 15 / 2163 }] }}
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
        width: small ? 17 : 52,
        height: small ? 9 : 18,
        alignSelf: small ? "flex-end" : "center",
        marginBottom: small ? 5 : 0,
        transform: [{ scaleX: mirrored ? -1 : 1 }],
      }}
    />
  );
}
