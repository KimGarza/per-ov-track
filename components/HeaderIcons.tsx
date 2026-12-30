import Svg, { Path, Rect, Line } from "react-native-svg";

// IoIosBookmarks (Ionicons, MIT) and LiaPrayingHandsSolid (Line Awesome, MIT).
// Render the original paths with the existing native SVG renderer.
const bookmarks = "M416 32v127.9l-22.9-14.5-9.1-6.4-9.1 6.4-22.9 14.5V32h-41.4c-22.5.2-40.6 18.8-40.6 41.4v313.2c0 7.5-5.8 14-13.3 14.4-8 .4-14.7-6-14.7-14V73.4c0-22.6-18.1-41.2-40.6-41.4H95.1C64.8 32 40 56.8 40 87.1v289.8c0 30.3 24.8 55.1 55.1 55.1l108-.1c4.2.1 8.3.6 12.2 1.4 15.3 3.1 26.8 16.6 26.6 32.2-.1 7.2 5.2 13.6 12.4 14.4 8.5.9 15.7-5.7 15.6-14.1-.2-15.8 11.4-29.4 26.9-32.5 3.8-.8 7.9-1.2 12-1.3l108 .1c30.3 0 55.1-24.8 55.1-55.1V87.1C472 56.8 446.3 32 416 32z";
const prayingHands = "M 15 3 C 13.355469 3 12 4.355469 12 6 L 12.015625 5.835938 L 11.03125 11.746094 L 9.140625 16.917969 C 9.105469 16.964844 9.0625 17 9 17 L 8 17 L 8 16 L 3 16 L 3 29 L 8 29 L 8 26 L 11.925781 26 C 13.570313 26 15.050781 25.203125 16 23.964844 C 16.949219 25.203125 18.429688 26 20.074219 26 L 24 26 L 24 29 L 29 29 L 29 16 L 24 16 L 24 17 L 23 17 C 22.9375 17 22.894531 16.964844 22.859375 16.917969 L 20.96875 11.746094 L 19.984375 5.835938 L 20 6 C 20 4.355469 18.644531 3 17 3 C 16.660156 3 16.3125 3.066406 16 3.226563 C 15.6875 3.066406 15.339844 3 15 3 Z M 14.964844 5.015625 C 14.984375 5.160156 15 5.488281 15 6 L 15 21.4375 C 14.722656 22.921875 13.445313 24 11.925781 24 L 8 24 L 8 19 L 9 19 C 9.785156 19 10.515625 18.574219 10.902344 17.890625 L 10.941406 17.816406 L 12.96875 12.253906 L 14 6.082031 L 14 6 C 14 5.449219 14.421875 5.035156 14.964844 5.015625 Z M 17.035156 5.015625 C 17.578125 5.035156 18 5.449219 18 6 L 18 6.082031 L 19.03125 12.253906 L 21.058594 17.816406 L 21.097656 17.890625 C 21.484375 18.574219 22.214844 19 23 19 L 24 19 L 24 24 L 20.074219 24 C 18.554688 24 17.277344 22.921875 17 21.4375 L 17 6 C 17 5.488281 17.015625 5.160156 17.035156 5.015625 Z M 5 18 L 6 18 L 6 27 L 5 27 Z M 26 18 L 27 18 L 27 27 L 26 27 Z";

export function HeaderIcon({ name, color, size = 26 }: {
  name: "journal" | "prayer";
  color: string;
  size?: number;
}) {
  return <Svg width={size} height={size} viewBox={name === "journal" ? "0 0 512 512" : "0 0 32 32"} aria-hidden>
    <Path d={name === "journal" ? bookmarks : prayingHands} fill={color} />
  </Svg>;
}

/** Consistent, theme-tinted native SVG icons with the existing icon renderer. */
export function NavigationIcon({ name, color, size = 24 }: {
  name: "moneybag" | "signout" | "layout";
  color: string;
  size?: number;
}) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color}
    strokeWidth={name === "signout" ? 2.5 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {name === "layout" ? <>
      {/* Feather layout (MIT): top bar and left pane. */}
      <Rect x={3} y={3} width={18} height={18} rx={2} ry={2} />
      <Line x1={3} y1={9} x2={21} y2={9} />
      <Line x1={9} y1={9} x2={9} y2={21} />
    </> : name === "moneybag" ? <>
      <Path d="M9 7 7 3h10l-2 4M9 7h6M8 7c-1.3 1.7-4 4.4-4 8.5V17a4 4 0 0 0 4 4h8a4 4 0 0 0 4-4v-1.5c0-4.1-2.7-6.8-4-8.5" />
      <Path d="M14.3 12.2c-.5-.8-1.2-1.2-2.3-1.2s-2 .6-2 1.5c0 2.3 4 1 4 3.3 0 .9-.8 1.7-2 1.7-1 0-1.9-.4-2.4-1.3M12 10v8.5" />
    </> : <>
      <Path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M9 12h11M16 8l4 4-4 4" />
    </>}
  </Svg>;
}
