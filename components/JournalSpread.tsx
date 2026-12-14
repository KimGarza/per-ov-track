import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { AccessibilityInfo, Image, PanResponder, Platform, Pressable, StyleSheet, View, type ImageSourcePropType } from "react-native";
import Svg, { Defs, FeColorMatrix, Filter, G, Image as SvgImage } from "react-native-svg";

const openBook: ImageSourcePropType = require("../assets/images/journal/open-journal.webp");
const turnSheets: [ImageSourcePropType, ImageSourcePropType] = [
  require("../assets/images/journal/left-turn.webp"),
  require("../assets/images/journal/right-turn.webp"),
];
const singleCorner = require("../assets/images/journal/single-daisy-corner.webp");
const doubleCorner = require("../assets/images/journal/double-daisy-corner.webp");
export const bookRatio = 1188 / 780;
export type PlayTurn = (direction: number, turns?: number) => Promise<void>;

function PageFlowers() {
  return <View accessible={false} pointerEvents="none" style={StyleSheet.absoluteFill}>
    <Image source={singleCorner} resizeMode="contain" style={[spread.flourish, spread.flourishTop, spread.flourishLeft]} />
    <Image source={singleCorner} resizeMode="contain"
      style={[spread.flourish, spread.flourishTop, spread.flourishRight, { transform: [{ scaleX: -1 }] }]} />
    <Image source={doubleCorner} resizeMode="contain"
      style={[spread.flourish, spread.flourishBottom, spread.flourishLeft, { transform: [{ scaleX: -1 }] }]} />
    <Image source={doubleCorner} resizeMode="contain" style={[spread.flourish, spread.flourishBottom, spread.flourishRight]} />
  </View>;
}

// Keep the image's original shadows. The warm curve strengthens the cover's
// red; the Gothic curve cools it to plum and leaves the ivory pages legible.
const warmTint = [
  1.10, -0.06, 0, 0, 0,
  0, 0.97, 0.01, 0, 0,
  0, 0, 0.98, 0, 0,
  0, 0, 0, 1, 0,
].join(" ");
const gothicTint = [
  0.60, 0.30, 0.03, 0, 0,
  0.10, 0.78, 0.05, 0, 0,
  0.24, 0.14, 0.65, 0, 0,
  0, 0, 0, 1, 0,
].join(" ");

export function JournalSpread({ gothic, canGoBack, canGoNext, onTurn, children }: {
  gothic: boolean;
  canGoBack: boolean;
  canGoNext: boolean;
  onTurn: (direction: number, play: PlayTurn) => void;
  children: (play: PlayTurn) => ReactNode;
}) {
  const [width, setWidth] = useState(0);
  const filterId = "journal-tint-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const tint = gothic ? gothicTint : warmTint;
  const [loaded, setLoaded] = useState([false, false]);
  const [reduce, setReduce] = useState(true);
  const [frame, setFrame] = useState<{ sheet: number; index: number }>();
  const [turnRequest, setTurnRequest] = useState<{ sheet: number; interval: number; turns: number; finish: () => void }>();

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduce(value); }).catch(() => {});
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      active = false;
      listener.remove();
    };
  }, []);

  useEffect(() => {
    if (!turnRequest) return;
    const { sheet, interval, turns, finish } = turnRequest;
    let start: number | undefined;
    let id: number;
    const tick = (now: number) => {
      start ??= now;
      const elapsedFrames = Math.floor((now - start) / interval);
      if (elapsedFrames >= 16 * turns) {
        setFrame(undefined);
        setTurnRequest(undefined);
        finish();
        return;
      }
      const index = elapsedFrames % 16;
      setFrame(current => current?.sheet === sheet && current.index === index ? current : { sheet, index });
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(id);
      finish();
    };
  }, [turnRequest]);

  const play = useCallback<PlayTurn>((direction, turns) => {
    const sheet = direction < 0 ? 0 : 1;
    if (reduce || !loaded[sheet]) return Promise.resolve();
    return new Promise<void>(finish => setTurnRequest({
      sheet, turns: Math.min(turns ?? 1, 4), interval: turns === undefined ? 36 : 9, finish,
    }));
  }, [loaded, reduce]);

  const turn = useCallback((direction: number) => {
    if (direction < 0 ? canGoBack : canGoNext) onTurn(direction, play);
  }, [canGoBack, canGoNext, onTurn, play]);
  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) =>
      Math.abs(gesture.dx) > 22 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.8,
    onPanResponderRelease: (_event, gesture) => {
      if (Math.abs(gesture.dx) > 50 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5)
        turn(gesture.dx > 0 ? -1 : 1);
    },
  }), [turn]);

  const height = width / bookRatio;
  const corner = (direction: number, lower = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={direction < 0 ? "Previous journal page" : "Next journal page"}
      accessible={!lower} aria-hidden={lower} importantForAccessibility={lower ? "no" : "auto"} tabIndex={lower ? -1 : 0}
      style={[spread.corner, direction < 0 ? spread.leftCorner : spread.rightCorner,
        lower ? spread.bottomCorner : spread.topCorner]}
      onPress={() => turn(direction)}
    />
  );

  return <View
    {...(Platform.OS !== "web" ? swipe.panHandlers : {})}
    onLayout={event => setWidth(event.nativeEvent.layout.width)} style={spread.book}
  >
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {width > 0 && <Svg width={width} height={height} accessible={false}>
        <Defs><Filter id={filterId} x="0%" y="0%" width="100%" height="100%">
          <FeColorMatrix type="matrix" values={tint} />
        </Filter></Defs>
        <G filter={`url(#${filterId})`}>
          {frame ? <SvgImage href={turnSheets[frame.sheet]} width={width * 4} height={height * 4}
            x={-(frame.index % 4) * width} y={-Math.floor(frame.index / 4) * height} preserveAspectRatio="none" />
            : <SvgImage href={openBook} width={width} height={height} preserveAspectRatio="none" />}
        </G>
      </Svg>}
      {turnSheets.map((source, sheet) => <Image key={sheet} source={source} accessible={false} fadeDuration={0}
        onLoad={() => setLoaded(value => value.map((ready, which) => ready || which === sheet))}
        style={spread.preload} />)}
    </View>
    {!frame && <><PageFlowers />{children(play)}</>}
    {!frame && canGoBack && <>{corner(-1)}{corner(-1, true)}</>}
    {!frame && canGoNext && <>{corner(1)}{corner(1, true)}</>}
  </View>;
}

const spread = StyleSheet.create({
  book: { aspectRatio: bookRatio, width: "100%", position: "relative", overflow: "hidden" },
  preload: { position: "absolute", width: 1, height: 1, opacity: 0 },
  flourish: { position: "absolute", width: "13%", height: "16%", opacity: 0.54 },
  flourishTop: { top: "5.75%" },
  flourishBottom: { bottom: "5.75%" },
  flourishLeft: { left: "6.5%" },
  flourishRight: { right: "6.5%" },
  corner: { position: "absolute", width: "7%", height: "14%", minWidth: 22, minHeight: 22 },
  leftCorner: { left: "3%" },
  rightCorner: { right: "3%" },
  topCorner: { top: "6%" },
  bottomCorner: { bottom: "5%" },
});
