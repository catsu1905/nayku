// Nayku branding: a small spaced wordmark, and a big faint watermark for the end of long lists
import { Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

export function NaykuWordmark() {
  const { theme } = useTheme();
  return (
    <Text
      accessibilityRole="header"
      style={{ color: theme.colors.accent, fontSize: 12, fontWeight: '900', letterSpacing: 5, marginBottom: 6 }}
    >
      NAYKU
    </Text>
  );
}

export function NaykuWatermark() {
  const { theme } = useTheme();
  return (
    <View pointerEvents="none" style={{ alignItems: 'center', marginTop: 48, marginBottom: 8 }}>
      <Text style={{ color: theme.colors.text, opacity: 0.07, fontSize: 64, fontWeight: '900', letterSpacing: 10 }}>
        NAYKU
      </Text>
    </View>
  );
}
