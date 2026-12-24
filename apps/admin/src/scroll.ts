/** Moves the page to a part that opened outside the visible area. */
export function showOnScreen(element: HTMLElement | null) {
  element?.scrollIntoView?.({ block: 'nearest' });
}
