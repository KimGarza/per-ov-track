import { useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { Animated, Platform, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";

type CalendarSwipeProps = {
  children: ReactNode; previous?: ReactNode; next?: ReactNode; page: string;
  onPrevious: () => void; onNext: () => void;
};
const calendarCardGap = 12;

// This controller is scoped to one keyed, mounted swipe track. Its private
// event state is only used by gesture callbacks, not by the React render.
function createSwipeLifecycle() {
  let generation = 0;
  let active = false;
  let settling = false;
  return {
    reset() { generation++; active = false; settling = false; },
    invalidate() { generation++; active = false; },
    start() { active = !settling; },
    canMove() { return active && !settling; },
    beginSettle() {
      if (!active || settling) return null;
      active = false;
      settling = true;
      return generation;
    },
    isCurrent(value: number) { return value === generation; },
    release() { settling = false; },
  };
}

export function CalendarSwipeArea(props: CalendarSwipeProps) {
  // Each committed month gets a fresh, centered animation value. Reusing the
  // old translated track with new children can briefly display the wrong month.
  return <SwipeTrack key={props.page} {...props} />;
}

function SwipeTrack({ children, previous, next, onPrevious, onNext }: CalendarSwipeProps) {
  const [width, setWidth] = useState(0);
  const [offset] = useState(() => new Animated.Value(0));
  const [lifecycle] = useState(createSwipeLifecycle);
  useLayoutEffect(() => {
    lifecycle.reset();
    offset.setValue(0);
    return () => {
      lifecycle.invalidate();
      offset.stopAnimation();
    };
  }, [lifecycle, offset, width]);
  const canGoPrevious = !!previous;
  const canGoNext = !!next;
  const stride = width + calendarCardGap;
  const gesture = useMemo(() => Gesture.Pan()
    .enabled(width > 0)
    .activeOffsetX([-16, 16])
    .failOffsetY([-18, 18])
    .runOnJS(true)
    .onStart(() => lifecycle.start())
    .onUpdate(({ translationX }) => {
      if (!lifecycle.canMove()) return;
      offset.setValue(Math.max(canGoNext ? -stride : 0, Math.min(canGoPrevious ? stride : 0, translationX)));
    })
    .onFinalize(({ translationX, velocityX }, success) => {
      const animationGeneration = lifecycle.beginSettle();
      if (animationGeneration === null) return;
      const projected = translationX + velocityX * 0.12;
      const direction = success && Math.abs(projected) >= width * 0.25 ? Math.sign(projected) : 0;
      const change = direction > 0 && canGoPrevious ? onPrevious : direction < 0 && canGoNext ? onNext : undefined;
      Animated.spring(offset, {
        toValue: change ? direction * stride : 0,
        damping: 24, stiffness: 230, mass: 0.8, overshootClamping: true, useNativeDriver: Platform.OS !== "web",
      }).start(({ finished }) => {
        if (!lifecycle.isCurrent(animationGeneration)) return;
        // Do not reset the completed offset: the destination remains visible
        // until the new month's keyed track is committed with offset zero.
        if (finished && change) change();
        else { lifecycle.release(); offset.setValue(0); }
      });
    }), [canGoNext, canGoPrevious, lifecycle, offset, onNext, onPrevious, stride, width]);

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
