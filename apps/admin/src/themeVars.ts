import { theme } from '@maatusanthai/shared';

/** Puts the shared theme into CSS variables, so styles.css never holds a fixed colour. */
export function applyThemeVariables(root: HTMLElement = document.documentElement): void {
  for (const [name, value] of Object.entries(theme.color)) {
    root.style.setProperty(`--color-${name}`, value);
  }
  for (const [name, { bg, text }] of Object.entries(theme.status)) {
    root.style.setProperty(`--status-${name}-bg`, bg);
    root.style.setProperty(`--status-${name}-text`, text);
  }
  theme.space.forEach((value, index) => root.style.setProperty(`--space-${index}`, `${value}px`));
  root.style.setProperty('--radius-field', `${theme.radius.field}px`);
  root.style.setProperty('--radius-card', `${theme.radius.card}px`);
  root.style.setProperty('--radius-chip', `${theme.radius.chip}px`);
  root.style.setProperty('--font-family', `'${theme.font.family}', system-ui, sans-serif`);
  root.style.setProperty('--touch-target', `${theme.touchTarget}px`);
}
