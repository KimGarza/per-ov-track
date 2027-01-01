import { Image, Platform, StyleSheet, View } from 'react-native';
import { Botanical } from './Botanical';
import { useAppTheme } from './ThemeProvider';

const stainedGlassTexture = require('../assets/images/peaceful-cathedral/stained-glass-texture.png');
const paperTexture = require('../assets/images/grace-and-bloom/paper-texture.png');

export function FaithBackdrop() {
  const { name, theme } = useAppTheme();
  const { background, backgroundLight, backgroundDeep, backgroundTopTint } = theme.colors;
  const gradient = `linear-gradient(150deg, ${backgroundDeep} 0%, ${background} 72%, ${backgroundLight} 100%)`;
  const gradientStyle = Platform.OS === 'web'
    ? { backgroundImage: gradient }
    : { experimental_backgroundImage: gradient };
  const topTint = `linear-gradient(180deg, ${backgroundTopTint} 0%, transparent 100%)`;
  const topTintStyle = Platform.OS === 'web' ? { backgroundImage: topTint } : { experimental_backgroundImage: topTint };
  return <View accessible={false} style={[{ pointerEvents: "none" }, StyleSheet.absoluteFill, { backgroundColor: background, overflow: 'hidden', isolation: 'isolate' }, gradientStyle]}>
    {backgroundTopTint !== 'transparent' && <View testID="background-top-tint" style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: 180 }, topTintStyle]} />}
    {name === 'grace' && <PaperOverlay />}
    {name === 'burgundy' && <StainedGlassOverlay />}
    {name === 'sanctuary' && <VelvetOverlay />}
  </View>;
}

function VelvetOverlay({ opacity = 1, radius = 0 }: { opacity?: number; radius?: number }) {
  return <View accessible={false} aria-hidden style={[StyleSheet.absoluteFill, {
    pointerEvents: 'none', mixBlendMode: 'soft-light', opacity, borderRadius: radius, overflow: 'hidden',
  }]}>
    <Image accessible={false} source={require('../assets/images/gothic-sanctuary/velvet.webp')}
      resizeMode="cover" style={{ width: '100%', height: '100%' }} />
  </View>;
}

export function VelvetSurface({ rounded = false }: { rounded?: boolean }) {
  const { name, theme } = useAppTheme();
  return name === 'grace' ? <VelvetOverlay opacity={0.22} radius={rounded ? theme.radius.card : 0} /> : null;
}

function StainedGlassOverlay() {
  return <View style={[StyleSheet.absoluteFill, { mixBlendMode: 'soft-light' }]}>
    <Image accessible={false} source={stainedGlassTexture} resizeMode="repeat"
      style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} />
  </View>;
}

function PaperOverlay() {
  // Bring the paper's mean to neutral gray, then amplify the grain around it.
  const tone = Platform.OS === 'web'
    ? 'brightness(0.952) contrast(4.5)'
    : [{ brightness: 0.952 }, { contrast: 4.5 }];
  return <View style={[StyleSheet.absoluteFill, { mixBlendMode: 'soft-light' }]}>
    <View style={[StyleSheet.absoluteFill, { filter: tone }]}>
      <Image accessible={false} source={paperTexture} resizeMode="cover"
        style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} />
    </View>
  </View>;
}

export function ThemeFloralAccent() {
  const { theme } = useAppTheme();
  if (theme.decoration !== 'botanical') return null;
  return <View accessible={false} style={{ pointerEvents: "none", position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: theme.radius.card, overflow: 'hidden' }}>
    <View style={{ position: 'absolute', right: -10, top: -46, opacity: 0.35 }}><Botanical small flipped /></View>
    <View style={{ position: 'absolute', left: -40, bottom: -70, opacity: 0.35 }}><Botanical small /></View>
  </View>;
}
