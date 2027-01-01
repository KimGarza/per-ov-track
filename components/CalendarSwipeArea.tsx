import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";

type CalendarSwipeProps = {
  children: ReactNode; previous?: ReactNode; next?: ReactNode; page: string;
  onPrevious: () => void; onNext: () => void;
};
const calendarCardGap = 12;

export function CalendarSwipeArea(props: CalendarSwipeProps) {
  // Each committed month gets a fresh, centered animation value. Reusing the
  // old translated track with new children can briefly display the wrong month.
  return <SwipeTrack key={props.page} {...props} />;
}

function SwipeTrack({ children, previous, next, onPrevious, onNext }: CalendarSwipeProps) {
  const [width, setWidth] = useState(0);
  const [offset] = useState(() => new Animated.Value(0));
  const settling = useRef(false);
  const gestureActive = useRef(false);
  const generation = useRef(0);
  useLayoutEffect(() => {
    generation.current++;
    settling.current = false;
    gestureActive.current = false;
    offset.setValue(0);
    return () => {
      generation.current++;
      offset.stopAnimation();
    };
  }, [offset, width]);
  const canGoPrevious = !!previous;
  const canGoNext = !!next;
  const stride = width + calendarCardGap;
  const gesture = useMemo(() => Gesture.Pan()
    .enabled(width > 0)
    .activeOffsetX([-16, 16])
    .failOffsetY([-18, 18])
    .runOnJS(true)
    .onStart(() => { gestureActive.current = !settling.current; })
    .onUpdate(({ translationX }) => {
      if (!gestureActive.current || settling.current) return;
      offset.setValue(Math.max(canGoNext ? -stride : 0, Math.min(canGoPrevious ? stride : 0, translationX)));
    })
    .onFinalize(({ translationX, velocityX }, success) => {
      if (!gestureActive.current || settling.current) return;
      gestureActive.current = false;
      settling.current = true;
      const projected = translationX + velocityX * 0.12;
      const direction = success && Math.abs(projected) >= width * 0.25 ? Math.sign(projected) : 0;
      const change = direction > 0 && canGoPrevious ? onPrevious : direction < 0 && canGoNext ? onNext : undefined;
      const animationGeneration = generation.current;
      Animated.spring(offset, {
        toValue: change ? direction * stride : 0,
        damping: 24, stiffness: 230, mass: 0.8, overshootClamping: true, useNativeDriver: Platform.OS !== "web",
      }).start(({ finished }) => {
        if (animationGeneration !== generation.current) return;
        // Do not reset the completed offset: the destination remains visible
        // until the new month's keyed track is committed with offset zero.
        if (finished && change) change();
        else { settling.current = false; offset.setValue(0); }
      });
    }), [canGoNext, canGoPrevious, offset, onNext, onPrevious, stride, width]);

  return <GestureDetector gesture={gesture}>
    <View style={{ overflow: "hidden" }} onLayout={({ nativeEvent }) => {
      const measured = nativeEvent.layout.width;
      setWidth(current => current === measured ? current : measured);
    }}>
      <Animated.View style={{ transform: [{ translateX: offset }] }}>
        {width > 0 && previous && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{ position: "absolute", left: -stride, width, top: 0 }}>{previous}</View>}
        {children}
        {width > 0 && next && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{ position: "absolute", left: stride, width, top: 0 }}>{next}</View>}
      </Animated.View>
    </View>
  </GestureDetector>;
}
