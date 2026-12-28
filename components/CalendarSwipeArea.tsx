import { useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { Animated, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";

export function CalendarSwipeArea({ children, previous, next, page, onPrevious, onNext }: {
  children: ReactNode; previous?: ReactNode; next?: ReactNode; page: string;
  onPrevious: () => void; onNext: () => void;
}) {
  const [width, setWidth] = useState(0);
  const [offset] = useState(() => new Animated.Value(0));
  const [snapping, setSnapping] = useState(false);
  useLayoutEffect(() => {
    offset.setValue(0);
    return () => offset.stopAnimation();
  }, [offset, page, width]);
  const canGoPrevious = !!previous;
  const canGoNext = !!next;
  const gesture = useMemo(() => Gesture.Pan()
    .enabled(width > 0 && !snapping)
    .activeOffsetX([-16, 16])
    .failOffsetY([-18, 18])
    .runOnJS(true)
    .onUpdate(({ translationX }) => {
      offset.setValue(Math.max(canGoNext ? -width : 0, Math.min(canGoPrevious ? width : 0, translationX)));
    })
    .onFinalize(({ translationX, velocityX }, success) => {
      const projected = translationX + velocityX * 0.12;
      const direction = success && Math.abs(projected) >= width * 0.25 ? Math.sign(projected) : 0;
      const change = direction > 0 && canGoPrevious ? onPrevious : direction < 0 && canGoNext ? onNext : undefined;
      setSnapping(true);
      Animated.spring(offset, {
        toValue: change ? direction * width : 0,
        damping: 24, stiffness: 230, mass: 0.8, overshootClamping: true, useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished && change) change();
        setSnapping(false);
      });
    }), [canGoNext, canGoPrevious, offset, onNext, onPrevious, snapping, width]);

  return <GestureDetector gesture={gesture}>
    <View style={{ overflow: "hidden" }} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      <Animated.View style={{ transform: [{ translateX: offset }] }}>
        {width > 0 && previous && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{ position: "absolute", left: -width, width, top: 0 }}>{previous}</View>}
        {children}
        {width > 0 && next && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{ position: "absolute", left: width, width, top: 0 }}>{next}</View>}
      </Animated.View>
    </View>
  </GestureDetector>;
}
