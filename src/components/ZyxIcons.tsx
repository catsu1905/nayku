// ZYX's own icons (04/12), drawn on a 24×24 grid like Ionicons so they sit next to them at the same size.
//   FeedIcon   Home → Community (a post card: avatar, two lines, body)
//   RoomIcon   Home → Music rooms. 10 drafts for Tyson to pick from; ROOM_ICON_VARIANT is the one in use.
import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

type P = { size?: number; color: string };
export const ROOM_ICON_VARIANT: number = 1;

export function FeedIcon({ size = 24, color }: P) {
  const k = { fill: 'none', stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3} y={3} width={18} height={18} rx={4} {...k} />
      <Circle cx={7.8} cy={7.8} r={2.2} fill={color} />
      <Path d="M12 6.8h6M12 9.4h4M3 12.6h18" {...k} />
    </Svg>
  );
}

export function RoomIcon({ size = 24, color, variant = ROOM_ICON_VARIANT }: P & { variant?: number }) {
  const k = { fill: 'none', stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const f = { fill: color };
  let body: React.ReactNode;
  switch (variant) {
    case 2: // house + note
      body = (<><Path d="M4 11L12 4l8 7v9H4z" {...k} /><Circle cx={11} cy={16.5} r={1.8} {...f} /><Path d="M12.7 16.5V11l2.4.9" {...k} /></>);
      break;
    case 3: // two headphones
      body = (<><Path d="M2.5 15a5.5 5.5 0 0 1 11 0" {...k} /><Rect x={1.5} y={14} width={3} height={5} rx={1} {...f} /><Rect x={11.5} y={14} width={3} height={5} rx={1} {...f} /><Path d="M10.5 11a5.5 5.5 0 0 1 11 0" {...k} /><Rect x={19.5} y={10} width={3} height={5} rx={1} {...f} /></>);
      break;
    case 4: // person broadcasting
      body = (<><Circle cx={12} cy={9.5} r={2.6} {...f} /><Path d="M7.5 19.5a4.5 4.5 0 0 1 9 0M5.5 6a8 8 0 0 0 0 9M18.5 6a8 8 0 0 1 0 9M3 3.5a12 12 0 0 0 0 14M21 3.5a12 12 0 0 1 0 14" {...k} /></>);
      break;
    case 5: // sofa + note
      body = (<><Path d="M5 16v-3a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M3 14h18v5H3zM5 19v2M19 19v2" {...k} /><Circle cx={10} cy={7} r={1.7} {...f} /><Path d="M11.6 7V2.5l2.6 1" {...k} /></>);
      break;
    case 6: // record + listeners around
      body = (<><Circle cx={12} cy={12} r={6.5} {...k} /><Circle cx={12} cy={12} r={1.8} {...f} /><Circle cx={12} cy={2.6} r={1.6} {...f} /><Circle cx={20.6} cy={16.5} r={1.6} {...f} /><Circle cx={3.4} cy={16.5} r={1.6} {...f} /></>);
      break;
    case 7: // chat bubble + note
      body = (<><Path d="M4 5h16a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 17h-9l-4.5 3.5V17H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 5z" {...k} /><Circle cx={10.5} cy={13} r={1.7} {...f} /><Path d="M12.1 13V8l2.6 1" {...k} /></>);
      break;
    case 8: // headphones + live dot
      body = (<><Path d="M4 16v-3a8 8 0 0 1 16 0v3" {...k} /><Rect x={3} y={14} width={4} height={7} rx={1.5} {...f} /><Rect x={17} y={14} width={4} height={7} rx={1.5} {...f} /><Circle cx={12} cy={13} r={2.4} fill="#E5484D" stroke={color} strokeWidth={1.4} /></>);
      break;
    case 9: // three people + note
      body = (<><Circle cx={6} cy={14} r={2} {...f} /><Circle cx={12} cy={12.5} r={2.2} {...f} /><Circle cx={18} cy={14} r={2} {...f} /><Path d="M2.8 21a3.2 3.2 0 0 1 6.4 0M8.2 20.5a3.8 3.8 0 0 1 7.6 0M14.8 21a3.2 3.2 0 0 1 6.4 0" {...k} /><Circle cx={10.8} cy={6.5} r={1.5} {...f} /><Path d="M12.2 6.5V2.5l2.4.9" {...k} /></>);
      break;
    case 10: // box room + note
      body = (<><Path d="M12 3l8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10" {...k} /><Circle cx={6.8} cy={15.2} r={1.2} {...f} /><Path d="M7.9 15.2v-3.6l1.6.8" {...k} /></>);
      break;
    default: // 1: door + note
      body = (<><Rect x={6} y={3} width={12} height={18} rx={2} {...k} /><Circle cx={11} cy={15.5} r={1.9} {...f} /><Path d="M12.8 15.5V8.5l2.6 1" {...k} /></>);
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {body}
    </Svg>
  );
}
