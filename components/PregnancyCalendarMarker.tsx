import { PregnancyIcon } from "./PregnancyIcons";
import { SymbolView } from "expo-symbols";
import Svg, { Circle, Path } from "react-native-svg";
import type { PregnancyMarker } from "@/utils/pregnancyCalendar";

export function PregnancyCalendarMarker({ mark, size, color }: { mark: PregnancyMarker; size: number; color: string }) {
  if (mark === "delivery") return <PregnancyIcon size={size} color={color} />;
  if (mark === "missed") return <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
    <Path d="M5 21L19 3" stroke={color} strokeWidth={2.5} strokeLinecap="round" />
  </Svg>;
  if (mark === "conception") {
    const name = { ios: "figure.child", android: "child_care", web: "child_care" } as const;
    return <SymbolView name={name} size={size} tintColor={color} />;
  }
  return <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <Circle cx={12} cy={12} r={10} fill={color} fillOpacity={0.14} stroke={color} strokeWidth={1.5} />
      <Path d={mark === "unclear" ? "M5 9h6m-3-3v6m4 5h6m-8 2 5-13" : mark === "positive" ? "M7 12h10m-5-5v10" : "M7 12h10"}
        fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" />
  </Svg>;
}
