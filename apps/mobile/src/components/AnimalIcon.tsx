import { theme } from '@maatusanthai/shared';
import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

/** Simple original line drawings, one per animal type. No emoji. */
const DRAWINGS: Record<string, string[]> = {
  cow: [
    'M10 30 Q10 22 18 22 L42 22 Q50 22 52 28 L56 28 Q60 28 60 24',
    'M14 30 L14 44 M22 30 L22 44 M40 30 L40 44 M48 30 L48 44',
    'M10 30 Q30 34 52 30 L52 24',
    'M52 24 Q54 16 60 18 Q62 22 60 24',
    'M34 32 Q34 38 30 38',
  ],
  bull: [
    'M10 30 Q10 20 20 20 L42 20 Q50 20 52 26 L58 26',
    'M14 30 L14 44 M22 30 L22 44 M40 30 L40 44 M48 30 L48 44',
    'M10 30 Q30 33 52 30 L52 26',
    'M24 20 Q28 14 34 20',
    'M56 26 Q54 18 50 16 M58 26 Q62 18 64 16',
  ],
  buffalo: [
    'M8 30 Q8 22 18 22 L44 22 Q52 22 54 28 L58 30',
    'M12 32 L12 44 M20 32 L20 44 M42 32 L42 44 M50 32 L50 44',
    'M8 30 Q30 36 54 30',
    'M54 28 Q48 18 42 22 M58 30 Q64 22 60 16',
  ],
  goat: [
    'M16 30 Q16 24 22 24 L40 24 Q46 24 48 20',
    'M20 30 L20 44 M26 30 L26 44 M38 30 L38 44 M44 30 L44 44',
    'M16 30 Q30 33 44 30 L48 20',
    'M48 20 Q50 12 46 8 M48 20 L54 22 L52 28',
  ],
  sheep: [
    'M16 32 Q12 26 18 22 Q22 16 30 20 Q36 14 42 20 Q50 20 48 28 Q50 34 42 34 L22 34 Q14 36 16 32',
    'M22 34 L22 44 M28 34 L28 44 M36 34 L36 44 M42 34 L42 44',
    'M48 26 L54 26 L54 32 L48 30',
  ],
};

export function AnimalIcon({ code, size = 56, color = theme.color.text }: { code: string; size?: number; color?: string }) {
  const paths = DRAWINGS[code] ?? DRAWINGS.cow ?? [];
  return (
    <Svg width={size} height={size * 0.75} viewBox="0 0 68 51" accessibilityElementsHidden>
      {paths.map((d) => (
        <Path key={d} d={d} stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {code === 'sheep' && <Circle cx={52} cy={28} r={0.8} fill={color} />}
    </Svg>
  );
}
