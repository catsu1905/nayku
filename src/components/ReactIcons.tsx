// Room reactions drawn by us (04/12) instead of the keyboard emoji set, Pop look: colour fill + ink outline.
// On the wire a reaction is still its emoji (older builds show the emoji, rooms.ts accepts it unchanged);
// this app draws the icon for it. An emoji that is not one of ours (from an older build) is drawn as text.
import React from 'react';
import { Text } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

export const REACTIONS = [
  { id: 'heart', emoji: '❤️' },
  { id: 'fire', emoji: '🔥' },
  { id: 'like', emoji: '👍' },
  { id: 'dislike', emoji: '👎' },
  { id: 'laugh', emoji: '😂' },
  { id: 'wow', emoji: '😮' },
  { id: 'star', emoji: '⭐' },
  { id: 'note', emoji: '🎵' },
] as const;
export type ReactionId = (typeof REACTIONS)[number]['id'];
export const DEFAULT_REACTION: ReactionId = 'heart';
export const reactionEmoji = (id: ReactionId) => REACTIONS.find((r) => r.id === id)!.emoji;
// older builds sent ❤ without the variation selector; compare without it
const strip = (s: string) => s.replace(/️/g, '');
export const reactionFromEmoji = (e: string): ReactionId | null => REACTIONS.find((r) => strip(r.emoji) === strip(e))?.id ?? null;

const INK = '#111111';
const THUMB = 'M8 10l3.5-6.5c.9-1.6 3.2-1 3.1.9L14.3 9H19c1.3 0 2.2 1.2 1.9 2.4l-1.7 6.6c-.3 1.2-1.3 2-2.5 2H8z';

export function ReactionIcon({ id, size = 28 }: { id: ReactionId; size?: number }) {
  const k = { stroke: INK, strokeWidth: 1.6, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  let body: React.ReactNode;
  switch (id) {
    case 'fire':
      body = (<><Path {...k} fill="#FF7A59" d="M12 2c1.3 3.4 6 5.6 6 11a6 6 0 0 1-12 0c0-2.4 1.1-4 2.3-5.2.2 2 1.2 3.2 2.4 3.5C10 7.6 10.8 4.8 12 2z" /><Path {...k} fill="#FFD23F" d="M12 12.3c.9 1.4 2.7 2.3 2.7 4.3a2.7 2.7 0 0 1-5.4 0c0-1.5.9-2.4 1.6-3.1.2.8.6 1.2 1 1.3 0-.9 0-1.7.1-2.5z" /></>);
      break;
    case 'like':
      body = (<><Rect {...k} fill="#7CC8F8" x={3} y={10} width={4} height={10} rx={1} /><Path {...k} fill="#7CC8F8" d={THUMB} /></>);
      break;
    case 'dislike':
      body = (<G transform="rotate(180 12 12)"><Rect {...k} fill="#A98BF5" x={3} y={10} width={4} height={10} rx={1} /><Path {...k} fill="#A98BF5" d={THUMB} /></G>);
      break;
    case 'laugh':
      body = (<><Circle {...k} fill="#FFD23F" cx={12} cy={12} r={9} /><Path {...k} fill="none" d="M7.5 10q1.5-1.6 3 0M13.5 10q1.5-1.6 3 0" /><Path {...k} fill={INK} d="M7.5 13.2h9a4.5 4.5 0 0 1-9 0z" /></>);
      break;
    case 'wow':
      body = (<><Circle {...k} fill="#FFD23F" cx={12} cy={12} r={9} /><Circle fill={INK} cx={9} cy={10} r={1.3} /><Circle fill={INK} cx={15} cy={10} r={1.3} /><Ellipse {...k} fill={INK} cx={12} cy={15.6} rx={2} ry={2.5} /></>);
      break;
    case 'star':
      body = <Path {...k} fill="#D4F25A" d="M12 2.8l2.8 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17l-5.7 3.1 1.2-6.3-4.6-4.4 6.3-.8z" />;
      break;
    case 'note':
      body = (<><Path {...k} fill="#FF9BD0" d="M9 18.2V5.5l11-2.3v12.5" /><Circle {...k} fill="#FF9BD0" cx={6.5} cy={18.2} r={2.8} /><Circle {...k} fill="#FF9BD0" cx={17.5} cy={15.7} r={2.8} /></>);
      break;
    default:
      body = <Path {...k} fill="#FF5A7A" d="M12 20.5s-8-4.6-8-10.4A4.4 4.4 0 0 1 12 7.4a4.4 4.4 0 0 1 8 2.7c0 5.8-8 10.4-8 10.4z" />;
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {body}
    </Svg>
  );
}

// For anything received over the wire: our icon when we have one, the emoji as text otherwise
export function ReactionGlyph({ emoji, size = 30 }: { emoji: string; size?: number }) {
  const id = reactionFromEmoji(emoji);
  if (id) return <ReactionIcon id={id} size={size} />;
  return <Text style={{ fontSize: size * 0.9 }}>{emoji}</Text>;
}

// Chat: two speech bubbles (the shape Tyson sent 04/12), filled
export function ChatsIcon({ size = 24, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path fill={color} d="M5.6 3.8h7.3a3.7 3.7 0 0 1 3.7 3.7v3.7a3.7 3.7 0 0 1-3.7 3.7h-1.4l-3.3 2.9c-.6.5-1.5.1-1.5-.7v-2.2a3.7 3.7 0 0 1-4.7-3.7V7.5a3.7 3.7 0 0 1 3.6-3.7z" />
      <Path fill={color} d="M18 7.4h.4a3.6 3.6 0 0 1 3.6 3.6v3.4a3.6 3.6 0 0 1-3.4 3.6v2c0 .8-.9 1.2-1.5.7l-3.1-2.7h-1.7c-.8 0-1.5-.2-2.1-.5l1.9-1.7h1.2a4.7 4.7 0 0 0 4.7-4.7z" />
    </Svg>
  );
}
