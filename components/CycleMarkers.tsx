import { calendarMarkerColors } from "@/constants/Theme";
import { mixColor, type BleedingAmount } from "@/utils/cycle";
import { StyleSheet, View } from "react-native";

export function bleedingColor(amount: BleedingAmount, red: string) {
  return mixColor(red, calendarMarkerColors.bleedingTint, [0.72, 0.5, 0.23, 0][amount - 1]);
}

export function DropMarker({ color, size, outline, mirrored }: {
  color: string;
  size?: number;
  outline?: string;
  mirrored?: boolean;
}) {
  return (
    <View
      pointerEvents="none"
      accessible={false}
      testID="menstrual-drop"
      style={size ? { width: size, height: size } : StyleSheet.absoluteFill}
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
          borderWidth: outline ? 0.7 : 0,
          borderColor: outline,
          transform: [{ rotate: mirrored ? "75deg" : "45deg" }],
        }}
      />
    </View>
  );
}
export function FlowerMarker({
  color,
  size,
}: {
  color: string;
  size?: number;
}) {
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={size ? { width: size, height: size } : StyleSheet.absoluteFill}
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
    </View>
  );
}


export function OtherObservationMarkers({ bleeding, discharge, red, outline }: {
  bleeding?: BleedingAmount;
  discharge?: boolean;
  red: string;
  outline: string;
}) {
  return (
    <View pointerEvents="none" accessible={false} style={{ flexDirection: "row", gap: 2, alignItems: "center" }}>
      {bleeding && (
        <View style={{ width: 15, height: 10 }}>
          {[[0, 0, 7], [6, 2, 7], [4, 5, 5]].map(([left, top, size]) => (
            <View key={left} style={{ position: "absolute", left, top }}>
              <DropMarker size={size} color={bleedingColor(bleeding, red)} outline={outline} />
            </View>
          ))}
        </View>
      )}
      {discharge && <DropMarker size={10} color={calendarMarkerColors.discharge} outline={outline} mirrored />}
    </View>
  );
}
