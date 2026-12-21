import { calendarMarkerColors } from "@/constants/Theme";
import { mixColor, type BleedingAmount, type CycleKind } from "@/utils/cycle";
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

export function bleedingColor(amount: BleedingAmount, red: string) {
  return mixColor(red, calendarMarkerColors.bleedingTint, [0.72, 0.5, 0.23, 0][amount - 1]);
}

export function botanicalPeriodColor(normal: string, amount: BleedingAmount = 3) {
  if (amount === 4) return mixColor(normal, "#270818", 0.28);
  return mixColor(normal, calendarMarkerColors.bleedingTint, [0.49, 0.25, 0][amount - 1]);
}

export function DropMarker({ color, size, outline, outlineWidth = 0.7 }: {
  color: string;
  size?: number;
  outline?: string;
  outlineWidth?: number;
}) {
  return (
    <View
      accessible={false}
      testID="menstrual-drop"
      style={[size ? { width: size, height: size } : StyleSheet.absoluteFill, { pointerEvents: "none" }]}
    >
      <View
        style={{
          position: "absolute",
          width: "70%",
          height: "70%",
          left: "15%",
          top: "17%",
          backgroundColor: color,
          borderTopLeftRadius: 2,
          borderTopRightRadius: 100,
          borderBottomLeftRadius: 100,
          borderBottomRightRadius: 100,
          borderWidth: outline ? outlineWidth : 0,
          borderColor: outline,
          transform: [{ rotate: "45deg" }],
        }}
      />
    </View>
  );
}
export function FlowerMarker({
  color,
  size,
  outlined = false,
  innerOutline,
}: {
  color: string;
  size?: number;
  outlined?: boolean;
  innerOutline?: string;
}) {
  if (outlined) return <View accessible={false} style={[size ? { width: size, height: size } : StyleSheet.absoluteFill, { pointerEvents: "none" }]}>
    <Svg width="100%" height="100%" viewBox="-2 -2 104 104">
      <Path d={flowerPerimeter} fill="none" stroke={color} strokeWidth={3.3} />
    </Svg>
  </View>;
  return (
    <View
      accessible={false}
      style={[size ? { width: size, height: size } : StyleSheet.absoluteFill, { pointerEvents: "none" }]}
    >
      {Array.from({ length: 5 }, (_, index) => {
        const angle = ((index * 72 - 90) * Math.PI) / 180;
        return (
          <View
            key={index}
            style={{
              position: "absolute",
              width: "52%",
              height: "52%",
              borderRadius: 100,
              left: `${24 + 24 * Math.cos(angle)}%`,
              top: `${24 + 24 * Math.sin(angle)}%`,
              backgroundColor: color,
            }}
          />
        );
      })}
      <View
        style={{
          position: "absolute",
          left: "20%",
          top: "20%",
          width: "60%",
          height: "60%",
          borderRadius: 100,
          backgroundColor: color,
        }}
      />
      {!!innerOutline && <View style={{ position: "absolute", inset: "18%" }}><FlowerMarker color={innerOutline} outlined /></View>}
    </View>
  );
}


// The perimeter follows the outer arcs of the five overlapping petal circles.
const flowerPerimeter = "M74.1 16.8 A26 26 0 0 1 89 62.7 A26 26 0 0 1 50 91 A26 26 0 0 1 11 62.7 A26 26 0 0 1 25.9 16.8 A26 26 0 0 1 74.1 16.8 Z";

export function TodayOutline({ kind, color }: { kind?: CycleKind; color: string }) {
  return (
    <View
      accessible={false}
      testID="today-outline"
      style={{ pointerEvents: "none", position: "absolute", inset: "3%" }}
    >
      {kind === "menstrual" ? (
        <DropMarker color="transparent" outline={color} outlineWidth={1.3} />
      ) : kind === "ovulation" ? (
        <Svg width="100%" height="100%" viewBox="-2 -2 104 104">
          <Path d={flowerPerimeter} fill="none" stroke={color} strokeWidth={3.3} />
        </Svg>
      ) : (
        <View style={[StyleSheet.absoluteFill, { borderWidth: 1.3, borderColor: color, borderRadius: 100 }]} />
      )}
    </View>
  );
}

export function OtherBleedingMarker({ bleeding, red }: { bleeding: BleedingAmount; red: string }) {
  return (
    <View
      accessible={false}
      testID="other-bleeding-marker"
      style={{ pointerEvents: "none", position: "absolute", width: "37%", aspectRatio: 1, left: "6%", bottom: -2 }}
    >
      <DropMarker color={bleedingColor(bleeding, red)} />
    </View>
  );
}
