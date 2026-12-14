import { useState } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";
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
const mothArtwork = require("../assets/images/gothic-sanctuary/moths.webp");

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
const lily = (angle = 0): FlowerSlot => ({ type: "lily", angle });
const daisy = (angle = 0): FlowerSlot => ({ type: "daisy", angle });
const trio = (angle = 0): FlowerSlot => ({ type: "trio", angle });
const flowerRows = [
  [lily(-9), daisy(), lily(9), trio(-5), lily(), daisy(-5), daisy(5)],
  [lily(-14), trio(5), lily(-8), daisy(-5), lily(), trio(4), lily(9), trio(-4)],
  [lily(), daisy(5), lily(9), trio(-5), lily(-9)],
  [lily(-7), trio(5), lily(7), daisy(-5), lily(), daisy(4)],
];

// Keep the lilies on the staggered grid. Daisies fill the gaps between them.
const spacedRows = flowerRows.map(slots => {
  let after = 0;
  let lilyPosition = -1;
  return slots.map((slot, index) => {
    if (slot.type === "lily") {
      lilyPosition++;
      after = 0;
      return { ...slot, position: lilyPosition };
    }
    after++;
    const nextLily = slots.findIndex((next, i) => i > index && next.type === "lily");
    const between = after + (nextLily < 0 ? slots.length : nextLily) - index - 1;
    return { ...slot, position: lilyPosition + after / (between + 1) };
  });
});

export function CalendarArtwork() {
  const { name, theme } = useAppTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  if (name === "sanctuary") return (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { margin: theme.frame.inset }]}>
      <Image accessible={false} source={mothArtwork} resizeMode="contain" style={{ width: "100%", height: "100%", opacity: 0.28 }} />
    </View>
  );
  if (name === "burgundy") return (
    <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { margin: theme.frame.inset, borderRadius: theme.radius.card - theme.frame.inset, overflow: "hidden" }]}>
      <Image accessible={false} source={chapelCalendarGlass} resizeMode="cover"
        style={{ width: "100%", height: "100%", opacity: 0.08 }} />
    </View>
  );
  if (name !== "grace") return null;
  const tile = Math.max(94, size.width / 3.7);
  // The WebP has transparent margins. Size the bloom independently of tile spacing.
  const flower = tile * 1.16;
  const overhang = (flower - tile) / 2;
  const columns = Math.ceil(size.width / tile) + 2;
  const rows = Math.ceil(size.height / (tile * 0.84)) + 1;
  const corner = Math.min(114, size.width * 0.16);
  const inset = theme.frame.inset + theme.frame.stroke;
  return (
    <View pointerEvents="none" accessible={false}
      onLayout={({ nativeEvent: { layout: { width, height } } }) => setSize(previous =>
        previous.width === width && previous.height === height ? previous : { width, height })}
      style={[StyleSheet.absoluteFill, { margin: inset, overflow: "hidden", borderRadius: theme.radius.card - inset }]}
    >
      {size.width > 0 && size.height > 0 && Array.from({ length: rows }, (_, row) => {
        const pattern = spacedRows[row % spacedRows.length];
        const lilies = pattern.filter(slot => slot.type === "lily").length;
        return Array.from({ length: Math.ceil(columns / lilies) }, (_, repeat) => pattern.map((slot, index) => {
          const single = slot.type === "daisy";
          const isLily = slot.type === "lily";
          const bloom = isLily ? flower : flower * (single ? 0.38 : 0.48);
          const center = (flower - bloom) / 2;
          const column = slot.position + repeat * lilies;
          const mirrored = (index + row * 2 + repeat) % 3 === 2;
          const flipTopToBottom = row >= 3 && repeat === 0 && !isLily && (index === 1 || index === 3 || index === 5);
          return <Image key={`${row}-${repeat}-${index}`} accessible={false}
            source={isLily ? watermarkArtwork : single ? daisyArtwork : daisyTrioArtwork}
            resizeMode="contain" style={{
              position: "absolute", width: bloom, height: bloom, opacity: isLily ? 0.62 : 0.38,
              left: column * tile - (row % 2 ? tile * 0.5 : tile * 0.08) - overhang + center,
              top: row * tile * 0.84 - tile * 0.13 - overhang + center,
              transform: [{ rotate: `${slot.angle}deg` }, { scaleX: mirrored ? -1 : 1 }, { scaleY: flipTopToBottom ? -1 : 1 }],
            }} />;
        }));
      })}
      <Image accessible={false} source={calendarCornerArtwork} resizeMode="contain"
        style={{ position: "absolute", top: 0, left: 0, width: corner, height: corner, transform: [{ rotate: "180deg" }] }} />
      <Image accessible={false} source={calendarLilyArtwork} resizeMode="contain"
        style={{ position: "absolute", bottom: 0, right: 0, width: corner, height: corner, transform: [{ scaleX: -1 }] }} />
    </View>
  );
}
