import { Image, View } from "react-native";
import { useAppTheme } from "./ThemeProvider";
const corner = require("../assets/images/top-left-corner.png");
const side = require("../assets/images/left-side.png");
const accent = require("../assets/images/bottom-right-corner.png");
const flourish = require("../assets/images/accent.png");
const divider = require("../assets/images/horizontal_line.png");
/** Art is anchored to each card, never the viewport, and cannot intercept presses. */
export function DecorativeFrame({
  variant = "calendar",
}: {
  variant?: "calendar" | "verse";
}) {
  const { theme } = useAppTheme();
  if (theme.decoration !== "botanical") return null;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        borderRadius: theme.radius.card,
      }}
    >
      <View
        style={{
          position: "absolute",
          inset: 7,
          borderWidth: 0.7,
          borderColor: theme.colors.frameGold,
          borderRadius: theme.radius.card - 5,
        }}
      />
      {variant === "calendar" ? (
        <>
          {(["left", "right"] as const).map((edge) => (
            <View
              key={edge}
              style={{
                position: "absolute",
                [edge]: 0,
                top: 10,
                bottom: 10,
                width: 52,
                justifyContent: "center",
              }}
            >
              <Image
                source={side}
                resizeMode="contain"
                style={{
                  width: "100%",
                  aspectRatio: 1 / 3,
                  maxHeight: "100%",
                  transform: [{ scaleX: edge === "right" ? -1 : 1 }],
                }}
              />
            </View>
          ))}
        </>
      ) : (
        <>
          <Image
            source={corner}
            resizeMode="contain"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: 72,
              height: 72,
            }}
          />
          <Image
            source={accent}
            resizeMode="contain"
            style={{
              position: "absolute",
              right: 0,
              bottom: 0,
              width: 72,
              height: 72,
            }}
          />
        </>
      )}
    </View>
  );
}
export function OrnamentalDivider() {
  const { theme } = useAppTheme();
  if (theme.decoration !== "botanical") return null;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={{ height: 22, overflow: "hidden", justifyContent: "center" }}
    >
      <Image
        source={divider}
        resizeMode="contain"
        style={{
          width: "100%",
          height: 56,
          position: "absolute",
          alignSelf: "center",
        }}
      />
    </View>
  );
}
export function TitleFlourish() {
  const { theme } = useAppTheme();
  if (theme.decoration !== "botanical") return null;
  return (
    <Image
      accessible={false}
      source={flourish}
      resizeMode="contain"
      style={{ width: 28, height: 18 }}
    />
  );
}
