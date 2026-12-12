import { Image, Platform, StyleSheet, View } from 'react-native';
import { Botanical } from './Botanical';
import { useAppTheme } from './ThemeProvider';

const stainedGlassTexture = require('../assets/images/peaceful-cathedral/stained-glass-texture.webp');
const stainedGlassArch = require('../assets/images/peaceful-cathedral/stained-glass-arch.webp');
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
    {name === 'burgundy' && <StainedGlassOverlay />}
    {name === 'sanctuary' && <View style={[StyleSheet.absoluteFill, { mixBlendMode: 'soft-light' }]}>
      <Image accessible={false} source={require('../assets/images/gothic-sanctuary/velvet.webp')} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
    </View>}
  </View>;
}

function StainedGlassOverlay() {
  return <>
    <View style={[StyleSheet.absoluteFill, { mixBlendMode: 'soft-light' }]}>
      <Image accessible={false} source={stainedGlassTexture} resizeMode="cover"
        style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]} />
    </View>
    <View style={{ position: 'absolute', top: 0, alignSelf: 'center', width: '100%', maxWidth: 1040, aspectRatio: 3 }}>
      <View style={[StyleSheet.absoluteFill, { mixBlendMode: 'soft-light', opacity: 0.42 }]}>
        <Image accessible={false} source={stainedGlassArch} resizeMode="contain"
          style={{ width: '100%', height: '100%' }} />
      </View>
      <Image accessible={false} source={stainedGlassArch} resizeMode="contain"
        style={{ width: '100%', height: '100%', opacity: 0.19 }} />
    </View>
  </>;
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
  return <View pointerEvents="none" accessible={false} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: theme.radius.card, overflow: 'hidden' }}>
    <View style={{ position: 'absolute', right: -10, top: -46, opacity: 0.35 }}><Botanical small flipped /></View>
    <View style={{ position: 'absolute', left: -40, bottom: -70, opacity: 0.35 }}><Botanical small /></View>
  </View>;
}
