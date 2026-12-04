// Home header as a bento grid (04/12): greeting card, Donate / stats / edit row, and the three tab tiles
// (For You / Community / Music rooms). Everything is Pop (PopCard / PopButton), cells sized with flex only.
import React, { useEffect } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { popMode, POP_ACCENTS } from '../theme/pop';
import { useT } from '../i18n';
import { useSession } from '../data/auth';
import { popShadowOffset, squareRadius } from './Glass';
import { EASE, PopButton, PopCard } from './PopKit';

export type HomeTabId = 'forYou' | 'community' | 'rooms';

const TABS: { id: HomeTabId; icon: 'musical-notes' | 'people' | 'radio'; key: 'home.tab.forYou' | 'home.tab.community' | 'home.tab.rooms' }[] = [
  { id: 'forYou', icon: 'musical-notes', key: 'home.tab.forYou' },
  { id: 'community', icon: 'people', key: 'home.tab.community' },
  { id: 'rooms', icon: 'radio', key: 'home.tab.rooms' },
];

// One tab tile. The selected one is yellow and lifted: it moves up-left by 2 px and (Pop) gets a longer hard shadow.
function TabTile({ id, icon, label, on, height, row, onPress }: { id: HomeTabId; icon: string; label: string; on: boolean; height: number; row: boolean; onPress: (v: HomeTabId) => void }) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const lift = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    lift.value = withTiming(on ? 1 : 0, { duration: reduced ? 0 : 180, easing: EASE });
  }, [on, reduced, lift]);
  const liftStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -2 * lift.value }, { translateY: -2 * lift.value }] }));
  const R = squareRadius(height);
  const o = popShadowOffset(R);
  const ink = on && popMode.on ? '#111111' : theme.colors.text;
  return (
    <Animated.View style={[{ flex: 1, minWidth: 0 }, liftStyle]}>
      <PopButton
        height={height}
        fill={on ? POP_ACCENTS.yellow : undefined}
        accessibilityLabel={label}
        onPress={() => {
          if (!on) Haptics.selectionAsync().catch(() => {});
          onPress(id);
        }}
        style={[
          { width: '100%', flexDirection: row ? 'row' : 'column', gap: row ? 6 : 4, paddingHorizontal: 6 },
          on && popMode.on && popMode.offset ? { boxShadow: `${o + 3}px ${o + 3}px 0px ${popMode.shadow}` } : null,
        ]}
      >
        <Ionicons name={icon as any} size={row ? 18 : 24} color={ink} />
        <Text numberOfLines={1} style={{ color: ink, fontSize: row ? 13 : 13.5, fontWeight: '800', flexShrink: 1 }}>
          {label}
        </Text>
      </PopButton>
    </Animated.View>
  );
}

// The three tab tiles alone. compact = the small sticky version (height 40, icon and label on one row).
export function HomeTabTiles({ value, onChange, compact, height = 76, gap = 12 }: { value: HomeTabId; onChange: (v: HomeTabId) => void; compact?: boolean; height?: number; gap?: number }) {
  const t = useT();
  const h = compact ? 40 : height;
  return (
    <View style={[{ flexDirection: 'row', gap: compact ? 8 : gap }, compact && { maxWidth: 330, width: '100%', alignSelf: 'center' }]}>
      {TABS.map((x) => (
        <TabTile key={x.id} id={x.id} icon={x.icon} label={t(x.key)} on={value === x.id} height={h} row={!!compact} onPress={onChange} />
      ))}
    </View>
  );
}

export function HomeBento({
  greeting,
  landscape,
  showTabs,
  tab,
  onTab,
  onDonate,
  onStats,
  onEdit,
  onLayout,
  fontStyle,
}: {
  greeting: string;
  landscape: boolean;
  showTabs: boolean;
  tab: HomeTabId;
  onTab: (v: HomeTabId) => void;
  onDonate: () => void;
  onStats: () => void;
  onEdit: () => void;
  onLayout?: (e: LayoutChangeEvent) => void;
  fontStyle?: any;
}) {
  const { theme } = useTheme();
  const t = useT();
  const session = useSession();
  const gap = landscape ? 10 : 12;
  const rowH = landscape ? 48 : 56;
  const date = new Date().toLocaleDateString(theme.language === 'vi' ? 'vi-VN' : 'en-US', { weekday: 'long', day: 'numeric', month: 'short' });
  const name = session && session.mode === 'account' ? session.username : '';
  const second = name ? `${name} · ${date}` : date;
  const iconColor = (fill?: boolean) => (popMode.on && fill ? '#111111' : theme.colors.text);
  return (
    <View onLayout={onLayout} style={{ gap }}>
      <PopCard innerStyle={{ paddingHorizontal: 16, paddingVertical: landscape ? 10 : 14 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.greeting, { color: theme.colors.text, fontSize: landscape ? 24 : 28 }, fontStyle]}>
          {greeting}
        </Text>
        <Text numberOfLines={1} style={{ color: theme.colors.textSecondary, fontSize: 14, fontWeight: '700', marginTop: 2 }}>
          {second}
        </Text>
      </PopCard>
      <View style={{ flexDirection: 'row', gap }}>
        <View style={{ flex: 2, minWidth: 0 }}>
          <PopButton height={rowH} fill={POP_ACCENTS.coral} label={t('donate.button')} accessibilityLabel={t('donate.button')} onPress={onDonate} style={{ width: '100%' }} icon={<Ionicons name="cash-outline" size={20} color={iconColor(true)} />} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <PopButton height={rowH} accessibilityLabel={t('stats.title')} onPress={onStats} style={{ width: '100%' }} icon={<Ionicons name="stats-chart" size={19} color={iconColor()} />} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <PopButton height={rowH} accessibilityLabel={t('home.edit.title')} onPress={onEdit} style={{ width: '100%' }} icon={<Ionicons name="options-outline" size={21} color={iconColor()} />} />
        </View>
      </View>
      {showTabs && <HomeTabTiles value={tab} onChange={onTab} height={landscape ? 64 : 76} gap={gap} />}
    </View>
  );
}

const styles = StyleSheet.create({
  greeting: { fontWeight: '800' },
});
