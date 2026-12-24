import { Image } from "react-native";
import Svg, { Path } from "react-native-svg";

export function PregnancyIcon({ color, size = 23 }: { color: string; size?: number }) {
  return <Image accessible={false} source={require("../assets/images/pregnancy/tracker.png")}
    resizeMode="contain" style={{ width: size, height: size, tintColor: color }} />;
}

export function PregnancyTestIcon({ size = 18, color }: { size?: number; color?: string }) {
  return <Image accessible={false}
    source={color ? require("../assets/images/pregnancy/test-outline.png") : require("../assets/images/pregnancy/test.png")}
    resizeMode="contain" style={{ width: size, height: size, tintColor: color,
      transform: [{ rotate: color ? "0deg" : "18deg" }] }} />;
}

export function PregnancyStatusIcon({ name, color, size = 16 }: { name: "late" | "pause" | "resume"; color: string; size?: number }) {
  const paths = {
    late: "M5 2h14v2h-1v2c0 2.8-1.3 4.4-4 6 2.7 1.6 4 3.2 4 6v2h1v2H5v-2h1v-2c0-2.8 1.3-4.4 4-6-2.7-1.6-4-3.2-4-6V4H5zm3 2v2c0 2.1 1.2 3.4 4 5 2.8-1.6 4-2.9 4-5V4z",
    pause: "M6 4h3a1 1 0 011 1v14a1 1 0 01-1 1H6a1 1 0 01-1-1V5a1 1 0 011-1zm9 0h3a1 1 0 011 1v14a1 1 0 01-1 1h-3a1 1 0 01-1-1V5a1 1 0 011-1z",
    resume: "M5 5v14h2V5zm5 0v14l10-7z",
  };
  return <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden><Path fill={color} d={paths[name]} /></Svg>;
}
