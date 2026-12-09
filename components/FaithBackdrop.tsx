import { Image, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Botanical } from './Botanical';
import { useAppTheme } from './ThemeProvider';

const paperTexture = require('../assets/images/grace-and-bloom/paper-texture.png');

export function FaithBackdrop() {
  const { name, theme } = useAppTheme();
  const { background, backgroundLight, backgroundDeep } = theme.colors;
  const gradient = `linear-gradient(150deg, ${backgroundDeep} 0%, ${background} 72%, ${backgroundLight} 100%)`;
  const gradientStyle = Platform.OS === 'web'
    ? { backgroundImage: gradient }
    : { experimental_backgroundImage: gradient };
  return <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { backgroundColor: background, overflow: 'hidden', isolation: 'isolate' }, gradientStyle]}>
    {name === 'grace' && <PaperOverlay />}
  </View>;
}

function PaperOverlay() {
  const { width, height } = useWindowDimensions();
  const tile = 360;
  const columns = Math.ceil(width / tile);
  const rows = Math.ceil(height / tile);
  // The supplied tile averages 134/255. Shift it to neutral gray for soft-light.
  const neutralize = Platform.OS === 'web' ? 'brightness(0.952)' : [{ brightness: 0.952 }];
  return <View style={[StyleSheet.absoluteFill, { mixBlendMode: 'soft-light' }]}>
    <View style={[StyleSheet.absoluteFill, { filter: neutralize }]}>
      {Array.from({ length: columns * rows }, (_, index) => (
        <Image key={index} accessible={false} source={paperTexture}
          style={{ position: 'absolute', width: tile, height: tile, top: Math.floor(index / columns) * tile, left: index % columns * tile }} />
      ))}
    </View>
  </View>;
}

export function ThemeFloralAccent() {
  const { theme } = useAppTheme();
  if (theme.decoration !== 'botanical') return null;
  return <View pointerEvents="none" accessible={false} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: theme.radius.card, overflow: 'hidden' }}>
    <View style={{ position: 'absolute', right: -10, top: -46, opacity: 0.35 }}><Botanical small flipped /></View>
    <View style={{ position: 'absolute', left: -40, bottom: -70, opacity: 0.35 }}><Botanical small /></View>
  </View>;
}
