import { Image } from 'expo-image';
import { View } from 'react-native';
import { useTheme } from '@/theme';

const mark = require('../../../assets/images/splash-icon.png') as number;

/** The LIMITBREAK mark on a soft glow. Decorative. */
export function AwakenedMark({ size = 96 }: { size?: number }) {
  const { c } = useTheme();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: size * 0.5, height: size * 0.5, borderRadius: size, boxShadow: `0 0 ${Math.round(size * 0.45)}px ${Math.round(size * 0.06)}px ${c.accent}55` }} />
      <Image source={mark} style={{ width: size, height: size }} contentFit="contain" />
    </View>
  );
}
