// The room's player drawn as a concert ticket (04/12): a body on top and a stub at the bottom, cut by a dashed tear
// line with a half-round notch at each side. The outline is vector so the notches are real holes (the page shows
// through). Pop: surface fill, ink outline and a hard shadow. Glass: the theme surface, a thin border, no shadow.
//   <RoomTicket stubHeight={56} stub={...}>body</RoomTicket>
import React, { useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { popMode } from '../theme/pop';

const R = 24; // corner radius
const NR = 12; // notch radius

function outline(w: number, h: number, tear: number, i: number) {
  const r = R;
  return [
    `M${r},${i}`,
    `H${w - r}`,
    `A${r - i},${r - i} 0 0 1 ${w - i},${r}`,
    `V${tear - NR}`,
    `A${NR},${NR} 0 0 0 ${w - i},${tear + NR}`,
    `V${h - r}`,
    `A${r - i},${r - i} 0 0 1 ${w - r},${h - i}`,
    `H${r}`,
    `A${r - i},${r - i} 0 0 1 ${i},${h - r}`,
    `V${tear + NR}`,
    `A${NR},${NR} 0 0 0 ${i},${tear - NR}`,
    `V${r}`,
    `A${r - i},${r - i} 0 0 1 ${r},${i}`,
    'Z',
  ].join(' ');
}

export function RoomTicket({ stubHeight, stub, children, style }: { stubHeight: number; stub: React.ReactNode; children: React.ReactNode; style?: any }) {
  const { theme } = useTheme();
  const pop = popMode.on;
  const [size, setSize] = useState({ w: 0, h: 0 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (Math.abs(width - size.w) > 0.5 || Math.abs(height - size.h) > 0.5) setSize({ w: width, h: height });
  };
  const lw = pop ? Math.min(popMode.line, 2.5) : 1;
  const o = pop && popMode.offset ? popMode.offset : 0;
  const ink = pop ? popMode.ink : theme.colors.border;
  const fill = pop ? theme.colors.surface : theme.colors.card ?? theme.colors.surface;
  const { w, h } = size;
  const tear = h - stubHeight;
  return (
    <View onLayout={onLayout} style={[{ marginRight: o, marginBottom: o }, style]}>
      {w > 0 && h > 0 && (
        <Svg pointerEvents="none" width={w + o} height={h + o} style={StyleSheet.absoluteFill}>
          {o > 0 && <Path d={outline(w, h, tear, lw / 2)} fill={popMode.shadow} transform={`translate(${o},${o})`} />}
          <Path d={outline(w, h, tear, lw / 2)} fill={fill} fillOpacity={pop ? 1 : 0.9} stroke={ink} strokeWidth={lw} />
          <Line x1={NR + 8} y1={tear} x2={w - NR - 8} y2={tear} stroke={ink} strokeWidth={pop ? 2 : 1} strokeDasharray="7 6" strokeLinecap="round" opacity={pop ? 0.55 : 0.6} />
        </Svg>
      )}
      <View>{children}</View>
      <View style={{ height: stubHeight, justifyContent: 'center' }}>{stub}</View>
    </View>
  );
}
