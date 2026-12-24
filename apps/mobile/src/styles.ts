import { theme } from '@maatusanthai/shared';
import type { TextStyle, ViewStyle } from 'react-native';

import { PAGE_WIDTH } from './lib/layout';

type TypeName = keyof typeof theme.type;

/** Text style from the theme scale. Prices and numbers use lining numerals. */
export function text(name: TypeName, weight: 'regular' | 'semibold' = 'regular'): TextStyle {
  const [fontSize, lineHeight] = theme.type[name];
  return {
    fontFamily: weight === 'semibold' ? 'MuktaMalar-SemiBold' : 'MuktaMalar-Regular',
    fontSize,
    lineHeight,
    color: theme.color.text,
    fontVariant: ['lining-nums', 'tabular-nums'], // in Mukta Malar only the tabular digits are full height
  };
}

/** Keeps a page in the middle on tablets. Phones are narrower, so nothing changes there. */
export const page: ViewStyle = { width: '100%', maxWidth: PAGE_WIDTH, alignSelf: 'center' };

export const space = theme.space;
export const color = theme.color;
