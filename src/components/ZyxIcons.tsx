// ZYX's own icons for the Home tab tiles (Tyson picked them 04/12), on a 24×24 grid like Ionicons.
//   ForYouIcon  draft 1: a door with a note, redrawn so the note sits in the middle of the door
//   FeedIcon    Community: a post card (avatar, two lines, body)
//   RoomIcon    draft 4: a person broadcasting
import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

type P = { size?: number; color: string };
const line = (color: string) => ({ fill: 'none', stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const });

export function ForYouIcon({ size = 24, color }: P) {
  const k = line(color);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={5} y={2.5} width={14} height={19} rx={3} {...k} />
      {/* note centred in the door: head left of the stem, flag to the right */}
      <Circle cx={10.6} cy={15.2} r={2.1} fill={color} />
      <Path d="M12.7 15.2V7.6c1 .2 2.3.9 2.8 2" {...k} />
    </Svg>
  );
}

export function FeedIcon({ size = 24, color }: P) {
  const k = line(color);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3} y={3} width={18} height={18} rx={4} {...k} />
      <Circle cx={7.8} cy={7.8} r={2.2} fill={color} />
      <Path d="M12 6.8h6M12 9.4h4M3 12.6h18" {...k} />
    </Svg>
  );
}

export function RoomIcon({ size = 24, color }: P) {
  const k = line(color);
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={9.5} r={2.6} fill={color} />
      <Path d="M7.5 19.5a4.5 4.5 0 0 1 9 0M6 6.2a7.5 7.5 0 0 0 0 8.6M18 6.2a7.5 7.5 0 0 1 0 8.6M3.2 3.6a11.5 11.5 0 0 0 0 13.8M20.8 3.6a11.5 11.5 0 0 1 0 13.8" {...k} />
    </Svg>
  );
}
