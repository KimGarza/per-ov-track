import { useId, useState } from "react";
import { Image, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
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
const watermarkArtwork = require("../assets/images/grace-and-bloom/watermark-lily.webp");
const daisyArtwork = require("../assets/images/grace-and-bloom/watermark-daisy.webp");
const daisyTrioArtwork = require("../assets/images/grace-and-bloom/watermark-daisy-trio.webp");
export const openBibleArtwork = require("../assets/images/grace-and-bloom/open-Bible.png");
export const chapelArtwork = require("../assets/images/grace-and-bloom/chapel.png");

const gothicFlourishArtwork = require("../assets/images/gothic-sanctuary/silver-flourish.webp");
export const gothicCrossArtwork = require("../assets/images/gothic-sanctuary/silver-cross.webp");
export const cathedralChapelArtwork = require("../assets/images/peaceful-cathedral/sunlit-chapel.png");

export const gothicBibleArtwork = require("../assets/images/gothic-sanctuary/open-Bible.webp");
export const gothicChapelArtwork = require("../assets/images/gothic-sanctuary/chapel.webp");
const chapelCalendarGlass = require("../assets/images/peaceful-cathedral/calendar-glass.png");
const mothArtwork = require("../assets/images/gothic-sanctuary/moths.png");

export const monthFlourishWidth = { compact: 32, regular: 86 };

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
      {theme.frame.mode === "double" && <View style={g.cardOuterContour} />}
      {theme.frame.mode !== "none" && <View testID="card-contour" style={g.cardContour} />}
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


type FlowerSlot = { type: "lily" | "daisy" | "trio"; angle: number };
function flower(type: FlowerSlot["type"], angle = 0): FlowerSlot {
  return { type, angle };
}

// Replace any slot with flower("lily", angle), flower("daisy", angle), or flower("trio", angle).
const flowerRows = [
  [flower("lily", -31), flower("lily", 17), flower("lily", -13), flower("lily", 39)],
  [flower("lily", 6), flower("lily", -52), flower("lily", 25), flower("lily", -23)],
  [flower("lily", 48), flower("lily", -8), flower("lily", -40), flower("lily", 31)],
];
const flowerImages = { lily: watermarkArtwork, daisy: daisyArtwork, trio: daisyTrioArtwork };
const flowerScale = { lily: 1.16, daisy: 0.6, trio: 0.72 };
const flowerOpacity = { lily: 0.62, daisy: 0.38, trio: 0.38 };

export function CalendarArtwork({ gracePattern = "line-art" }: { gracePattern?: "line-art" | "tiles" }) {
  const { name, theme } = useAppTheme();
  if (name === "sanctuary") return (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { margin: theme.frame.inset }]}>
      <Image accessible={false} source={mothArtwork} resizeMode="contain" style={{ width: "100%", height: "100%", opacity: 0.7 }} />
    </View>
  );
  if (name === "burgundy") return (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { margin: theme.frame.inset, borderRadius: theme.radius.card - theme.frame.inset, overflow: "hidden" }]}>
      <Image accessible={false} source={chapelCalendarGlass} resizeMode="cover"
        style={{ width: "100%", height: "100%", opacity: 0.08 }} />
    </View>
  );
  if (name !== "grace") return null;
  const inset = theme.frame.inset + theme.frame.stroke;
  const radius = theme.radius.card - inset;
  if (gracePattern === "tiles") return <TiledCalendarFlowers inset={inset} radius={radius} />;
  return <VintageCalendarLilies inset={inset} radius={radius} tint={theme.colors.accentOnBackground} />;
}

function VintageCalendarLilies({ inset, radius, tint }: { inset: number; radius: number; tint: string }) {
  const filterId = "vintage-lily-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const rgb = [1, 3, 5].map(start => parseInt(tint.slice(start, start + 2), 16) / 255);
  const luminanceWeights = [0.2126, 0.7152, 0.0722];
  const luminance = rgb.reduce((sum, channel, index) => sum + channel * luminanceWeights[index], 0);
  // Shift hue around the artwork’s gray values, leaving alpha and luminance intact before gamut clipping.
  const matrix = rgb.flatMap(channel => [...luminanceWeights, 0, channel - luminance])
    .concat([0, 0, 0, 1, 0]).join(" ");
  return (
    <View pointerEvents="none" accessible={false}
      style={[StyleSheet.absoluteFill, { margin: inset, overflow: "hidden", borderRadius: radius }]}>
      <View style={[StyleSheet.absoluteFill, { transform: [{ scale: 1.04 }], opacity: 0.1 }]}>
        <Svg width="100%" height="100%" viewBox="0 0 1254 1254" preserveAspectRatio="xMidYMid slice">
          <Defs><Filter id={filterId} x="0%" y="0%" width="100%" height="100%">
            <FeColorMatrix type="matrix" values={matrix} />
          </Filter></Defs>
          <G filter={`url(#${filterId})`}>
            <SvgImage href={vintageLilyArtwork} width={1254} height={1254} />
          </G>
        </Svg>
      </View>
    </View>
  );
}

function TiledCalendarFlowers({ inset, radius }: { inset: number; radius: number }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const tile = Math.max(94, size.width / 3.7);
  // The WebP has transparent margins. Size the bloom independently of tile spacing.
  const columns = Math.ceil(size.width / tile) + 2;
  const rows = Math.ceil(size.height / (tile * 0.84)) + 1;
  const corner = Math.min(114, size.width * 0.16);
  return (
    <View pointerEvents="none" accessible={false}
      onLayout={({ nativeEvent: { layout: { width, height } } }) => setSize(previous =>
        previous.width === width && previous.height === height ? previous : { width, height })}
      style={[StyleSheet.absoluteFill, { margin: inset, overflow: "hidden", borderRadius: radius }]}
    >
      {size.width > 0 && size.height > 0 && Array.from({ length: rows }, (_, row) => {
        const pattern = flowerRows[row % flowerRows.length];
        if (!pattern?.length) return null;
        return Array.from({ length: columns }, (_, column) => {
          const slot = pattern[column % pattern.length];
          const bloom = tile * flowerScale[slot.type];
          const center = (tile - bloom) / 2;
          return <Image key={`${row}-${column}`} accessible={false}
            source={flowerImages[slot.type]}
            resizeMode="contain" style={{
              position: "absolute", width: bloom, height: bloom, opacity: flowerOpacity[slot.type],
              left: column * tile - (row % 2 ? tile * 0.5 : tile * 0.08) + center,
              top: row * tile * 0.84 - tile * 0.13 + center,
              transform: [{ rotate: `${slot.angle}deg` }],
            }} />;
        });
      })}
      <Image accessible={false} source={calendarCornerArtwork} resizeMode="contain"
        style={{ position: "absolute", top: 0, left: 0, width: corner, height: corner, transform: [{ rotate: "180deg" }] }} />
      <Image accessible={false} source={calendarLilyArtwork} resizeMode="contain"
        style={{ position: "absolute", bottom: 0, right: 0, width: corner, height: corner, transform: [{ scaleX: -1 }] }} />
    </View>
  );
}


export function ShadowedCross({ style }: { style: StyleProp<ViewStyle> }) {
  const { name, theme } = useAppTheme();
  const source = name === "sanctuary" ? gothicCrossArtwork : brandCrossArtwork;
  const color = theme.colors.crossShadow ?? theme.colors.cardShadow;
  const supportsFilter = Platform.OS === "web" || (Platform.OS === "android" && Number(Platform.Version) >= 31);
  const filter = Platform.OS === "web"
    ? `drop-shadow(0px 1px 1.5px ${color})`
    : [{ dropShadow: { offsetX: 0, offsetY: 1, standardDeviation: 1.5, color } }];
  return <View pointerEvents="none" style={[style, supportsFilter && { filter }]}>
    {!supportsFilter && <Image accessible={false} source={source} resizeMode="contain"
      style={{ position: "absolute", top: 1, left: 0, width: "100%", height: "100%", tintColor: color }} />}
    <Image accessible={false} source={source} resizeMode="contain" style={{ width: "100%", height: "100%" }} />
  </View>;
}
