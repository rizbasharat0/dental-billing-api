import { Link } from 'react-router-dom';
import { AgingReport, api, Claim, ClaimStatus } from '../api';
import { AgingBar, BUCKETS } from '../components/AgingBar';
import { ErrorNote, Loading } from '../components/Notice';
import { date, money, STATUS_LABEL } from '../format';
import { useAsync } from '../useAsync';

const WORK_QUEUE: { status: ClaimStatus; hint: string }[] = [
  { status: 'DRAFT', hint: 'ready to submit' },
  { status: 'SUBMITTED', hint: 'waiting on the clearinghouse' },
  { status: 'ACCEPTED', hint: 'waiting on payment' },
  { status: 'PARTIALLY_PAID', hint: 'balance still open' },
  { status: 'REJECTED', hint: 'need correcting' },
];

export function Overview() {
  const report = useAsync(() => api<AgingReport>('/reports/ar-aging'), []);
  const claims = useAsync(() => api<Claim[]>('/claims?limit=200'), []);

  if (report.error) return <ErrorNote>{report.error}</ErrorNote>;
  if (!report.data) return <Loading what="the A/R report" />;
  const { totals, byPayer, asOf } = report.data;
  const scale = Math.max(...byPayer.map((p) => p.totalCents), 1);
  const counts = new Map<ClaimStatus, number>();
  for (const c of claims.data ?? []) counts.set(c.status, (counts.get(c.status) ?? 0) + 1);

  return (
    <div className="page">
      <header className="page-head">
        <h1>Money owed by insurers</h1>
        <p className="muted">
          {totals.claimCount} open claims as of {date(asOf)}, grouped by how long ago the service was done.
        </p>
      </header>

      <section className="owed">
        <p className="owed-total">{money(totals.totalCents)}</p>
        <ul className="legend">
          {BUCKETS.map((b) => (
            <li key={b.key}>
              <span className={`swatch ${b.className}`} aria-hidden="true" />
              <span>{b.label}</span>
              <strong>{money(totals[b.key])}</strong>
            </li>
          ))}
        </ul>
      </section>

      <section className="payers" aria-label="Balance by payer">
        {byPayer.length === 0 && <p className="muted">Nothing is owed right now. Submitted claims show up here.</p>}
        {byPayer.map((p) => (
          <div key={p.payerName} className="payer-row">
            <div className="payer-name">
              <strong>{p.payerName}</strong>
              <span className="muted">
                {p.claimCount} {p.claimCount === 1 ? 'claim' : 'claims'}
              </span>
            </div>
            <AgingBar buckets={p} scaleCents={scale} />
            <span className="payer-total">{money(p.totalCents)}</span>
          </div>
        ))}
      </section>

      <section>
        <h2>Work queue</h2>
        <ul className="queue">
          {WORK_QUEUE.map((q) => (
            <li key={q.status}>
              <strong>{counts.get(q.status) ?? 0}</strong>
              <Link to={`/claims?status=${q.status}`}>{STATUS_LABEL[q.status]}</Link>
              <span className="muted">{q.hint}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
