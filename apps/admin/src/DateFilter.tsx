import { PRESETS, indiaToday, type RangeName, type useDateRange } from './dateRange';
import { useI18n } from './i18n';

/** All, last 7, 15, 30 days, 6 months, 1 year, or a start and an end date. */
export function DateFilter({ value }: { value: ReturnType<typeof useDateRange> }) {
  const { t } = useI18n();
  const { range, choose, setDay } = value;
  const names: RangeName[] = ['all', ...PRESETS];
  const today = indiaToday();
  return (
    <div className="filter">
      <label className="filter">
        {t.admin.dates.label}
        <select value={range.name} onChange={(e) => choose(names.find((n) => n === e.target.value) ?? 'all')}>
          {names.map((name) => (
            <option key={name} value={name}>
              {t.admin.dates.names[name]}
            </option>
          ))}
        </select>
      </label>
      {range.name === 'custom' && (
        <>
          <label className="filter">
            {t.admin.dates.start}
            <input type="date" required max={today} value={range.start ?? ''} onChange={(e) => setDay('start', e.target.value)} />
          </label>
          <label className="filter">
            {t.admin.dates.end}
            <input type="date" required max={today} value={range.end ?? ''} onChange={(e) => setDay('end', e.target.value)} />
          </label>
        </>
      )}
    </div>
  );
}
