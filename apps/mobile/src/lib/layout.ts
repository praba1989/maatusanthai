/** Forms and reading pages never get wider than this; it is used by the `page` style. */
export const PAGE_WIDTH = 640;

/** Animal cards per row: 2 on phones, 3 on small tablets and turned phones, 4 on large tablets. One less with very large text. */
export function columnsFor(width: number, fontScale = 1): number {
  const columns = width >= 1000 ? 4 : width >= 600 ? 3 : width >= 340 ? 2 : 1;
  return fontScale > 1.3 ? Math.max(1, columns - 1) : columns;
}
