import type { AgingBuckets } from '../api';
import { money } from '../format';

export const BUCKETS = [
  { key: 'days0To30Cents', label: '0-30 days', className: 'age-1' },
  { key: 'days31To60Cents', label: '31-60 days', className: 'age-2' },
  { key: 'days61To90Cents', label: '61-90 days', className: 'age-3' },
  { key: 'days90PlusCents', label: 'Over 90 days', className: 'age-4' },
] as const;

/**
 * One payer's open balance as a single bar split by age. `scaleCents` is the
 * largest total on the page, so bars for different payers are comparable.
 */
export function AgingBar({ buckets, scaleCents }: { buckets: AgingBuckets; scaleCents: number }) {
  const summary = BUCKETS.map((b) => `${b.label}: ${money(buckets[b.key])}`).join(', ');
  return (
    <div className="aging-bar" role="img" aria-label={summary}>
      {BUCKETS.map((b) =>
        buckets[b.key] > 0 ? (
          <span
            key={b.key}
            className={b.className}
            style={{ width: `${(buckets[b.key] / Math.max(scaleCents, 1)) * 100}%` }}
            title={`${b.label}: ${money(buckets[b.key])}`}
          />
        ) : null,
      )}
    </div>
  );
}
