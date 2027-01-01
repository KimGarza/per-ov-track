import { Image, View } from "react-native";
import Svg, { Path } from "react-native-svg";

export function PregnancyIcon({ color, size = 23 }: { color: string; size?: number }) {
  return <View accessible={false} style={{ width: size, height: size, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
    <Image accessible={false} source={require("../assets/images/pregnancy/tracker-new.webp")}
      resizeMode="contain" fadeDuration={0} style={{ width: size * 1.45, height: size * 1.45, tintColor: color }} />
  </View>;
}

export function PregnancyTestIcon({ size = 18, color }: { size?: number; color?: string }) {
  return <Image accessible={false}
    source={color ? require("../assets/images/pregnancy/test-outline.png") : require("../assets/images/pregnancy/test.png")}
    resizeMode="contain" style={{ width: size, height: size, tintColor: color,
      transform: [{ rotate: color ? "0deg" : "18deg" }] }} />;
}

export function PregnancyStatusIcon({ name, color, size = 16 }: { name: "pause" | "resume"; color: string; size?: number }) {
  const paths = {
    pause: "M6 4h3a1 1 0 011 1v14a1 1 0 01-1 1H6a1 1 0 01-1-1V5a1 1 0 011-1zm9 0h3a1 1 0 011 1v14a1 1 0 01-1 1h-3a1 1 0 01-1-1V5a1 1 0 011-1z",
    resume: "M5 5v14h2V5zm5 0v14l10-7z",
  };
  return <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden><Path fill={color} d={paths[name]} /></Svg>;
}
