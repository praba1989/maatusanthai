import { useWindowDimensions } from 'react-native';

/** Forms and reading pages never get wider than this; it is used by the `page` style. */
export const PAGE_WIDTH = 640;

/** Animal cards per row: 1 on phones, 2 on small tablets and turned phones, 3 on large tablets. */
export function columnsFor(width: number): number {
  if (width >= 1000) return 3;
  return width >= 600 ? 2 : 1;
}

export function useColumns(): number {
  return columnsFor(useWindowDimensions().width);
}
