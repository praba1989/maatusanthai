import { theme } from '@maatusanthai/shared';
import type { TextStyle } from 'react-native';

type TypeName = keyof typeof theme.type;

/** Text style from the theme scale. Prices and numbers use lining numerals. */
export function text(name: TypeName, weight: 'regular' | 'semibold' = 'regular'): TextStyle {
  const [fontSize, lineHeight] = theme.type[name];
  return {
    fontFamily: weight === 'semibold' ? 'MuktaMalar-SemiBold' : 'MuktaMalar-Regular',
    fontSize,
    lineHeight,
    color: theme.color.text,
    fontVariant: ['lining-nums'],
  };
}

export const space = theme.space;
export const color = theme.color;
