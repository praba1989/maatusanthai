import { useSearchParams } from 'react-router';

export const PRESETS = ['7d', '15d', '30d', '6m', '1y', 'custom'] as const;
export type Preset = (typeof PRESETS)[number];
/** `all` means no date filter. Every page starts with it. */
export type RangeName = Preset | 'all';

export interface DateRange {
  name: RangeName;
  /** India days, as 2026-12-31. Both days are included. */
  start: string | undefined;
  end: string | undefined;
}

/** Today in India, wherever the browser is. */
export function indiaToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function daysBefore(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/** The same day some months earlier. 31 August minus 6 months is the last day of February. */
function monthsBefore(day: string, months: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  const dayOfMonth = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(dayOfMonth, lastDay));
  return date.toISOString().slice(0, 10);
}

/** "Last 7 days" is today and the 6 days before it. */
export function presetDays(name: Exclude<Preset, 'custom'>, today = indiaToday()): { start: string; end: string } {
  const start = {
    '7d': () => daysBefore(today, 6),
    '15d': () => daysBefore(today, 14),
    '30d': () => daysBefore(today, 29),
    '6m': () => monthsBefore(today, 6),
    '1y': () => monthsBefore(today, 12),
  }[name]();
  return { start, end: today };
}

const isDay = (value: string | null): value is string => value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** The chosen dates are kept in the page address, so a refresh or a link from the dashboard keeps them. */
export function useDateRange() {
  const [params, setParams] = useSearchParams();
  const asked = params.get('range');
  let name: RangeName = PRESETS.find((p) => p === asked) ?? 'all';
  const from = params.get('start');
  const to = params.get('end');
  let days: { start?: string; end?: string } = {};
  if (name === 'custom') {
    if (isDay(from) && isDay(to) && from <= to) days = { start: from, end: to };
    else name = 'all';
  }
  if (name !== 'custom' && name !== 'all') days = presetDays(name);
  const range: DateRange = { name, start: days.start, end: days.end };

  function choose(next: RangeName) {
    // Custom starts with the days that are on the screen now.
    const now = range.start && range.end ? { start: range.start, end: range.end } : presetDays('7d');
    setParams(next === 'custom' ? { range: next, ...now } : { range: next }, { replace: true });
  }
  /** Moving one date past the other moves both, so the range is always valid. */
  function setDay(which: 'start' | 'end', value: string) {
    if (!isDay(value) || value > indiaToday()) return;
    const start = which === 'start' ? value : (range.start ?? value);
    const end = which === 'end' ? value : (range.end ?? value);
    setParams({ range: 'custom', start: which === 'end' && start > end ? end : start, end: which === 'start' && end < start ? start : end }, { replace: true });
  }
  return { range, choose, setDay };
}

/** For the API: only the dates that are set. */
export function rangeQuery({ start, end }: DateRange): { start?: string; end?: string } {
  return start && end ? { start, end } : {};
}
