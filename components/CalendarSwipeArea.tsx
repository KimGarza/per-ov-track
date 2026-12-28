import { useMemo, useState, type ReactNode } from "react";
import { Animated } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";

export function CalendarSwipeArea({ children, onPrevious, onNext }: {
  children: ReactNode; onPrevious?: () => void; onNext?: () => void;
}) {
  const [offset] = useState(() => new Animated.Value(0));
  const gesture = useMemo(() => Gesture.Pan()
    .activeOffsetX([-24, 24])
    .failOffsetY([-18, 18])
    .runOnJS(true)
    .onEnd(event => {
      if (Math.abs(event.translationX) < 55 || Math.abs(event.translationX) < Math.abs(event.translationY) * 1.5) return;
      const direction = Math.sign(event.translationX);
      const change = direction > 0 ? onPrevious : onNext;
      if (!change) return;
      change();
      offset.setValue(-direction * 28);
      Animated.timing(offset, { toValue: 0, duration: 185, useNativeDriver: true }).start();
    }), [offset, onPrevious, onNext]);
  return <GestureDetector gesture={gesture}>
    <Animated.View style={{ transform: [{ translateX: offset }] }}>{children}</Animated.View>
  </GestureDetector>;
}
