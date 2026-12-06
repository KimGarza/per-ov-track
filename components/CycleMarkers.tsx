import { StyleSheet, View } from "react-native";

export function DropMarker({ color, size }: { color: string; size?: number }) {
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
          transform: [{ rotate: "45deg" }],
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
