import { useId, useState } from "react";
import { Image, Platform, StyleSheet, View, type ImageSourcePropType, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, FeColorMatrix, Filter, G, Image as SvgImage } from "react-native-svg";
import { useAppTheme } from "./ThemeProvider";

// Reuse these slots and dimensions when a theme gets its own artwork.
const artwork = {
  flourish: require("../assets/images/grace-and-bloom/flourish.png"),
  line: require("../assets/images/grace-and-bloom/line.png"),
  halfLine: require("../assets/images/grace-and-bloom/half-line.png"),
};

export const brandCrossArtwork = require("../assets/images/grace-and-bloom/cross-plain.png");
const calendarCornerArtwork = require("../assets/images/grace-and-bloom/corner-curls.png");
const calendarLilyArtwork = require("../assets/images/grace-and-bloom/large-lily.png");
export const verseRailArtwork = require("../assets/images/grace-and-bloom/lily-rail.png");
const vintageLilyArtwork = require("../assets/images/grace-and-bloom/vintage-lily-lineart.png");
export const openBibleArtwork = require("../assets/images/grace-and-bloom/open-Bible.png");
export const chapelArtwork = require("../assets/images/grace-and-bloom/chapel.png");

const gothicFlourishArtwork = require("../assets/images/gothic-sanctuary/silver-flourish.webp");
export const gothicCrossArtwork = require("../assets/images/gothic-sanctuary/silver-cross.webp");
export const cathedralChapelArtwork = require("../assets/images/peaceful-cathedral/sunlit-chapel.png");

export const gothicBibleArtwork = require("../assets/images/gothic-sanctuary/open-Bible.webp");
export const gothicChapelArtwork = require("../assets/images/gothic-sanctuary/chapel.webp");
const chapelCalendarGlass = require("../assets/images/peaceful-cathedral/calendar-glass.png");
const mothArtwork = require("../assets/images/gothic-sanctuary/moths.webp");

export const monthFlourishWidth = { compact: 32, regular: 86 };

const edgeFade = 18;
const cardEdges = [
  { direction: "180deg", style: { top: 0, left: 0, right: 0, height: edgeFade } },
  { direction: "0deg", style: { bottom: 0, left: 0, right: 0, height: edgeFade } },
  { direction: "90deg", style: { top: 0, bottom: 0, left: 0, width: edgeFade } },
  { direction: "270deg", style: { top: 0, bottom: 0, right: 0, width: edgeFade } },
] as const;

export function CardContour({ strengthened = false }: { strengthened?: boolean }) {
  const { name, theme, styles: g } = useAppTheme();
  const color = theme.colors.calendarEdge;
  const contourColor = strengthened && name === "grace" ? {
    borderColor: theme.colors.frameGold + "80", borderWidth: 1.25,
  } : undefined;
  return (
    <View
      accessible={false}
      style={[{ pointerEvents: "none" }, StyleSheet.absoluteFill, { borderRadius: theme.radius.card, overflow: "hidden" }]}
    >
      {cardEdges.map(({ direction, style }) => {
        const gradient = `linear-gradient(${direction}, ${color}60, ${color}00)`;
        return <View key={direction} style={{
          position: "absolute",
          ...style,
          ...(Platform.OS === "web" ? { backgroundImage: gradient } : { experimental_backgroundImage: gradient }),
        }} />;
      })}
      {theme.frame.mode === "double" && <View style={[g.cardOuterContour, contourColor]} />}
      {theme.frame.mode !== "none" && <View testID="card-contour" style={[g.cardContour, contourColor]} />}
    </View>
  );
}

export function OrnamentalDivider({ half = false }: { half?: boolean }) {
  const { theme } = useAppTheme();
  const [width, setWidth] = useState(0);
  const scale = half ? width / 2172 : width / 2164;
  return (
    <View
      accessible={false}
      style={{ pointerEvents: "none",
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
  const { name } = useAppTheme();
  const source = name === "sanctuary" ? gothicFlourishArtwork : artwork.flourish;
  if (small) {
    return (
      <View accessible={false} style={{ width: compact ? monthFlourishWidth.compact : monthFlourishWidth.regular, height: compact ? 20 : 34, alignSelf: "center", alignItems: "center", justifyContent: "center" }}>
        <Image
          accessible={false}
          source={source}
          resizeMode="contain"
          style={{ width: "100%", height: "100%", transform: [{ scaleX: mirrored ? -1 : 1 }] }}
        />
      </View>
    );
  }
  return <Image accessible={false} source={source} resizeMode="contain" style={{ width: 52, height: 18, alignSelf: "center" }} />;
}


export function CalendarArtwork() {
  const { name, theme } = useAppTheme();
  const [width, setWidth] = useState(0);
  if (name === "sanctuary") return (
    <View style={[StyleSheet.absoluteFill, { margin: theme.frame.inset, pointerEvents: "none" }]} aria-hidden>
      <TintedArtwork source={mothArtwork} width={1024} height={1536}
        tint={theme.colors.accentOnBackground} opacity={0.28} />
    </View>
  );
  if (name === "burgundy") return (
    <View style={[StyleSheet.absoluteFill, { margin: theme.frame.inset, borderRadius: theme.radius.card - theme.frame.inset, overflow: "hidden", pointerEvents: "none" }]} aria-hidden>
      <Image source={chapelCalendarGlass} resizeMode="cover" style={{ width: "100%", height: "100%", opacity: 0.08 }} />
    </View>
  );
  if (name !== "grace") return null;
  const inset = theme.frame.inset + theme.frame.stroke;
  const corner = Math.min(114, width * 0.16);
  const lowerCorner = Math.min(134, width * 0.19);
  return (
    <View aria-hidden onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={[StyleSheet.absoluteFill, { margin: inset, overflow: "hidden", borderRadius: theme.radius.card - inset, pointerEvents: "none" }]}>
      <TintedArtwork source={vintageLilyArtwork} width={1254} height={1254}
        tint={theme.colors.accentOnBackground} opacity={0.15} crop />
      <Image source={calendarCornerArtwork} resizeMode="contain"
        style={{ position: "absolute", top: 0, left: 0, width: corner, height: corner, transform: [{ rotate: "180deg" }] }} />
      <Image source={calendarLilyArtwork} resizeMode="contain"
        style={{ position: "absolute", bottom: 0, right: 0, width: lowerCorner, height: lowerCorner, transform: [{ scaleX: -1 }] }} />
    </View>
  );
}

function TintedArtwork({ source, width, height, tint, opacity, crop }: {
  source: ImageSourcePropType; width: number; height: number; tint: string; opacity: number; crop?: boolean;
}) {
  const filterId = "calendar-tint-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const rgb = [1, 3, 5].map(start => parseInt(tint.slice(start, start + 2), 16) / 255);
  const luminanceWeights = [0.2126, 0.7152, 0.0722];
  const luminance = rgb.reduce((sum, channel, index) => sum + channel * luminanceWeights[index], 0);
  // Shift the hue while keeping the source artwork’s shading and transparency.
  const matrix = rgb.flatMap(channel => [...luminanceWeights, 0, channel - luminance])
    .concat([0, 0, 0, 1, 0]).join(" ");
  return (
    <View style={[StyleSheet.absoluteFill, { opacity }, crop && { transform: [{ scale: 1.04 }] }]}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio={crop ? "xMidYMid slice" : "xMidYMid meet"}>
        <Defs><Filter id={filterId} x="0%" y="0%" width="100%" height="100%">
          <FeColorMatrix type="matrix" values={matrix} />
        </Filter></Defs>
        <G filter={`url(#${filterId})`}>
          <SvgImage href={source} width={width} height={height} />
        </G>
      </Svg>
    </View>
  );
}

export function ShadowedCross({ style }: { style: StyleProp<ViewStyle> }) {
  const { name, theme } = useAppTheme();
  const source = name === "sanctuary" ? gothicCrossArtwork : brandCrossArtwork;
  const color = theme.colors.crossShadow ?? theme.colors.cardShadow;
  const offsetY = name === "grace" ? 2 : 1;
  const blur = name === "grace" ? 2 : 1.5;
  const supportsFilter = Platform.OS === "web" || (Platform.OS === "android" && Number(Platform.Version) >= 31);
  const filter = Platform.OS === "web"
    ? `drop-shadow(0px ${offsetY}px ${blur}px ${color})`
    : [{ dropShadow: { offsetX: 0, offsetY, standardDeviation: blur, color } }];
  return <View style={[{ pointerEvents: "none" }, style, supportsFilter && { filter }]}>
    {!supportsFilter && <Image accessible={false} source={source} resizeMode="contain"
      style={{ position: "absolute", top: offsetY, left: 0, width: "100%", height: "100%", tintColor: color }} />}
    <Image accessible={false} source={source} resizeMode="contain" style={{ width: "100%", height: "100%" }} />
  </View>;
}
