import { View } from 'react-native';
import { Text } from './Themed';
import { OrnamentalDivider } from './DecorativeFrame';
import { PiFlowerFill } from './PhosphorFlowerFill';
import { useAppTheme } from './ThemeProvider';
import { mixColor } from "@/utils/cycle";
import { dailyVerse } from '@/utils/faith';

export function FormSectionHeading({ title }: { title: string }) {
  const { styles: g } = useAppTheme();
  return (
    <View style={[g.row, { alignItems: 'center' }]}>
      <Text accessibilityRole="header" style={[g.sectionHeading, { flexShrink: 1 }]}>{title}</Text>
      <OrnamentalDivider half />
    </View>
  );
}
export function Encouragement({ day }: { day: string }) {
  const { styles: g } = useAppTheme();
  const verse = dailyVerse(day);
  return <View style={g.encouragement}><Text style={g.eyebrow}>✝ A little encouragement</Text><Text style={[g.body, { fontFamily: g.sectionHeading.fontFamily }]}>{verse.text}</Text><Text style={g.scriptureReference}>{verse.reference} · KJV</Text></View>;
}
export function FlowerMood({ mood, selected = false, small = false, inlineSize }: { mood: string; selected?: boolean; small?: boolean; inlineSize?: number }) {
  const { theme, name } = useAppTheme();
  const size = inlineSize ?? (small ? 32 : theme.forms.flowerSize);
  const sleepy = mood === 'Calm' || mood === 'Tired';
  const worried = mood === 'Emotional' || mood === 'Anxious';
  const ink = theme.colors.text;
  return <View accessible={false} style={{ pointerEvents: "none", width: size, height: size }}>
    <PiFlowerFill size={size} color={selected ? theme.colors.roseSoft : name === "grace" ? mixColor(theme.colors.roseWash, theme.colors.rose, 0.23) : theme.colors.roseWash} />
    <View style={{ position: 'absolute', left: size * 0.2, top: size * 0.2, width: size * 0.6, height: size * 0.6, borderRadius: size, borderWidth: 0.8, borderColor: ink, backgroundColor: theme.colors.surface, alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', gap: size * 0.11, marginTop: size * 0.19 }}>
        {[0, 1].map(eye => <View key={eye} style={{ width: size * 0.09, height: sleepy ? size * 0.04 : size * 0.065, borderBottomWidth: sleepy ? 1 : 0, borderColor: ink, borderRadius: size, backgroundColor: sleepy ? 'transparent' : ink }} />)}
      </View>
      <View style={{ width: size * 0.15, height: size * 0.09, marginTop: size * 0.06, borderBottomWidth: worried ? 0 : 1, borderTopWidth: worried ? 1 : 0, borderColor: ink, borderRadius: size }} />
    </View>
    {mood === 'Tired' && <Text style={{ position: 'absolute', top: -4, right: 0, color: ink, fontSize: inlineSize ? Math.max(5, inlineSize * 0.26) : small ? 8 : 11 }}>zᶻ</Text>}
    {mood === 'Emotional' && <View style={{ position: 'absolute', right: size * 0.23, top: size * 0.53, width: size * 0.05, height: size * 0.1, borderRadius: size, backgroundColor: theme.colors.rose }} />}
  </View>;
}
