import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Image, Platform, Pressable, StyleSheet, View, type ImageSourcePropType } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Svg, { Defs, FeColorMatrix, Filter, G, Image as SvgImage, RadialGradient, Rect, Stop } from "react-native-svg";
import { reportError } from "@/src/services/diagnostics";
import type { ThemeName } from "@/constants/Theme";

type JournalArtwork = {
  openBook: ImageSourcePropType;
  turnSheets: readonly [ImageSourcePropType, ImageSourcePropType];
};

const fallbackOpenBook: ImageSourcePropType = require("../assets/images/journal/open-journal.webp");
const fallbackTurnSheets: JournalArtwork["turnSheets"] = [
  require("../assets/images/journal/left-turn.webp"),
  require("../assets/images/journal/right-turn.webp"),
];
const journalArtwork: Record<ThemeName, JournalArtwork> = {
  grace: {
    openBook: require("../assets/images/grace-and-bloom/open-journal.png"),
    turnSheets: [
      require("../assets/images/grace-and-bloom/journal-left-turn.webp"),
      require("../assets/images/grace-and-bloom/journal-right-turn.webp"),
    ],
  },
  sanctuary: {
    openBook: require("../assets/images/gothic-sanctuary/open-journal.png"),
    turnSheets: [
      require("../assets/images/gothic-sanctuary/journal-left-turn.webp"),
      require("../assets/images/gothic-sanctuary/journal-right-turn.webp"),
    ],
  },
  burgundy: { openBook: fallbackOpenBook, turnSheets: fallbackTurnSheets },
};
const singleCorner = require("../assets/images/journal/single-daisy-corner.webp");
const doubleCorner = require("../assets/images/journal/double-daisy-corner.webp");
export const bookRatio = 1188 / 780;
// Transparent margins around the visible binding in the source artwork.
export const bookLeftInset = (theme: ThemeName) => theme === "burgundy" ? 30 / 1188 : 42 / 1782;
export const bookTopInset = (theme: ThemeName) => theme === "burgundy" ? 54 / 780 : 82 / 1170;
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

// Retain the warm treatment for the legacy journal artwork.
const warmTint = [
  1.10, -0.06, 0, 0, 0,
  0, 0.97, 0.01, 0, 0,
  0, 0, 0.98, 0, 0,
  0, 0, 0, 1, 0,
].join(" ");

export function JournalSpread({ themeName, canGoBack, canGoNext, onTurn, children, compact = false, panEnabled = true, focusedSide = 0, onFocusSide }: {
  themeName: ThemeName;
  compact?: boolean;
  panEnabled?: boolean;
  focusedSide?: 0 | 1;
  onFocusSide?: (side: 0 | 1) => void;
  canGoBack: boolean;
  canGoNext: boolean;
  onTurn: (direction: number, play: PlayTurn) => void;
  children: (play: PlayTurn) => ReactNode;
}) {
  const [viewportWidth, setViewportWidth] = useState(0);
  const width = compact ? viewportWidth * 2 : viewportWidth;
  const [side, setSide] = useState<0 | 1>(focusedSide);
  const sideRef = useRef<0 | 1>(focusedSide);
  const pan = useRef(new Animated.Value(0)).current;
  const filterId = "journal-tint-" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const { openBook, turnSheets } = journalArtwork[themeName];
  const useLegacyTint = themeName === "burgundy";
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
  const snap = useCallback((next: 0 | 1) => {
    sideRef.current = next;
    setSide(next);
    if (reduce) pan.setValue(-next * viewportWidth);
    else Animated.timing(pan, { toValue: -next * viewportWidth, duration: 210, useNativeDriver: true }).start();
    onFocusSide?.(next);
  }, [pan, viewportWidth, onFocusSide, reduce]);
  useEffect(() => {
    pan.setValue(compact ? -sideRef.current * viewportWidth : 0);
  }, [compact, pan, viewportWidth]);
  useEffect(() => {
    if (sideRef.current === focusedSide) return;
    sideRef.current = focusedSide;
    setSide(focusedSide);
    pan.setValue(compact ? -focusedSide * viewportWidth : 0);
  }, [compact, focusedSide, pan, viewportWidth]);
  const move = useCallback((direction: number) => {
    if (compact && ((direction > 0 && side === 0) || (direction < 0 && side === 1))) {
      if (panEnabled) snap(direction > 0 ? 1 : 0);
    } else turn(direction);
  }, [compact, side, snap, turn, panEnabled]);
  const swipe = useMemo(() => Gesture.Pan()
    .enabled((compact ? panEnabled : (canGoBack || canGoNext)) && !turnRequest)
    .activeOffsetX([-24, 24])
    .failOffsetY([-18, 18])
    .runOnJS(true)
    .onEnd(({ translationX, translationY }) => {
      if (Math.abs(translationX) < 50 || Math.abs(translationX) < Math.abs(translationY) * 1.5) return;
      move(translationX > 0 ? -1 : 1);
    }), [canGoBack, canGoNext, move, turnRequest, compact, panEnabled]);

  const height = width / bookRatio;
  const corner = (direction: number, lower = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={direction < 0 ? "Previous journal page" : "Next journal page"}
      accessible={!lower} aria-hidden={lower} importantForAccessibility={lower ? "no" : "auto"} tabIndex={lower ? -1 : 0}
      style={[spread.corner, direction < 0 ? spread.leftCorner : spread.rightCorner,
        lower ? spread.bottomCorner : spread.topCorner]}
      hitSlop={6}
      onPress={() => move(direction)}
    />
  );

  const shadowId = filterId + "-shadow";
  return <View>
    <View accessible={false} style={[spread.shadow, { pointerEvents: "none" }]}>
      <Svg width="100%" height="100%">
        <Defs><RadialGradient id={shadowId}>
          <Stop offset="0%" stopColor="#28151E" stopOpacity={0.4} />
          <Stop offset="58%" stopColor="#28151E" stopOpacity={0.22} />
          <Stop offset="100%" stopColor="#28151E" stopOpacity={0} />
        </RadialGradient></Defs>
        <Rect width="100%" height="100%" fill={`url(#${shadowId})`} />
      </Svg>
    </View>
    <GestureDetector gesture={swipe} touchAction="pan-y">
      <View collapsable={false} onLayout={event => setViewportWidth(event.nativeEvent.layout.width)} style={[spread.book, compact && { aspectRatio: bookRatio / 2 }]}>
        <Animated.View style={{ width: compact ? width : "100%", height: "100%", transform: [{ translateX: compact ? pan : 0 }] }}>
        <View style={[StyleSheet.absoluteFill, { pointerEvents: "none" }]}>
          {width > 0 && Platform.OS === "android" && !useLegacyTint && !frame && <Image source={openBook} resizeMode="stretch" fadeDuration={0} accessible={false}
            style={[StyleSheet.absoluteFill, { width, height }]} onError={() => reportError("journal-artwork", new Error("Unable to render journal paper"))} />}
          {width > 0 && (Platform.OS !== "android" || useLegacyTint || !!frame) && <Svg width={width} height={height} aria-hidden>
            {useLegacyTint && <Defs><Filter id={filterId} x="0%" y="0%" width="100%" height="100%">
              <FeColorMatrix type="matrix" values={warmTint} />
            </Filter></Defs>}
            <G filter={useLegacyTint ? `url(#${filterId})` : undefined}>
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
        {!frame && (canGoBack || (compact && side === 1)) && <>{corner(-1)}{corner(-1, true)}</>}
        {!frame && (canGoNext || (compact && side === 0)) && <>{corner(1)}{corner(1, true)}</>}
        </Animated.View>
      </View>
    </GestureDetector>
  </View>;
}

const spread = StyleSheet.create({
  book: { aspectRatio: bookRatio, width: "100%", position: "relative", overflow: "hidden" },
  shadow: { position: "absolute", left: "4%", right: "4%", bottom: "-2%", height: "14%" },
  preload: { position: "absolute", width: 1, height: 1, opacity: 0 },
  flourish: { position: "absolute", width: "13%", height: "16%", opacity: 0.54 },
  flourishTop: { top: "5.75%" },
  flourishBottom: { bottom: "5.75%" },
  flourishLeft: { left: "7.5%" },
  flourishRight: { right: "7.5%" },
  corner: { position: "absolute", width: "7%", height: "14%", minWidth: 32, minHeight: 32 },
  leftCorner: { left: "3%" },
  rightCorner: { right: "3%" },
  topCorner: { top: "6%" },
  bottomCorner: { bottom: "5%" },
});
