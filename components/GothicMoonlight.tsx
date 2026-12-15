import { useId } from "react";
import { View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";

type MoonlightProps = { width: number; height: number; x: number; y?: number };

// Draw the same canvas in page coordinates on both surfaces. The calendar copy
// is clipped by its own frame, so scrolling or opening the options can't move the beam relative to the page.
export function GothicMoonlight({ width, height, x, y = 0 }: MoonlightProps) {
  const id = `moonlight-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const sourceX = width * 1.08;
  const sourceY = Math.min(90, width * 0.13);
  return (
    <View accessible={false} style={{ pointerEvents: "none", position: "absolute", left: -x, top: -y, width, height }}>
      <Svg width={width} height={height}>
        <Defs>
          <RadialGradient id={id} cx={sourceX} cy={sourceY} rx={width * 1.12} ry={width * 0.28}
            gradientUnits="userSpaceOnUse" gradientTransform={`rotate(-24 ${sourceX} ${sourceY})`}>
            <Stop offset="0" stopColor="#EADFFF" stopOpacity={0.25} />
            <Stop offset="0.38" stopColor="#D7BEF8" stopOpacity={0.14} />
            <Stop offset="0.72" stopColor="#D7BEF8" stopOpacity={0.035} />
            <Stop offset="1" stopColor="#D7BEF8" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={width} height={height} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
