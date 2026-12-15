import { Link, Outlet, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, Claim, ClaimStatus, Patient } from '../api';
import { permissions, useAuth } from '../auth';
import { ErrorNote, Loading } from '../components/Notice';
import { StatusBadge } from '../components/StatusBadge';
import { date, money, STATUS_LABEL } from '../format';
import { useAsync } from '../useAsync';

const FILTERS: (ClaimStatus | 'ALL')[] = ['ALL', 'DRAFT', 'SUBMITTED', 'ACCEPTED', 'PARTIALLY_PAID', 'PAID', 'REJECTED', 'DENIED'];

export interface ClaimsOutletContext {
  patients: Map<string, Patient>;
  refreshList: () => void;
}

export function Claims() {
  const { me } = useAuth();
  const can = permissions(me?.role);
  const navigate = useNavigate();
  const { claimId } = useParams();
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? 'ALL') as ClaimStatus | 'ALL';

  const claims = useAsync(
    () => api<Claim[]>(`/claims?limit=200${status === 'ALL' ? '' : `&status=${status}`}`),
    [status],
  );
  const patients = useAsync(() => api<Patient[]>('/patients?limit=200'), []);
  const byId = new Map((patients.data ?? []).map((p) => [p.id, p]));

  return (
    <div className={claimId ? 'page with-panel' : 'page'}>
      <header className="page-head row">
        <div>
          <h1>Claims</h1>
          <p className="muted">Every claim this practice has created, most recently created first.</p>
        </div>
        {can.createClaims && (
          <Link className="button primary" to="/claims/new">
            New claim
          </Link>
        )}
      </header>

      <div className="filters" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={status === f}
            onClick={() => setParams(f === 'ALL' ? {} : { status: f })}
          >
            {f === 'ALL' ? 'All' : STATUS_LABEL[f]}
          </button>
        ))}
      </div>

      <ErrorNote>{claims.error}</ErrorNote>
      {claims.loading && !claims.data ? (
        <Loading what="claims" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date of service</th>
                <th>Patient</th>
                <th>Status</th>
                <th className="num">Charged</th>
                <th className="num hide-with-panel">Paid</th>
                <th className="num">Open</th>
              </tr>
            </thead>
            <tbody>
              {claims.data?.length === 0 && (
                <tr>
                  <td colSpan={6} className="muted">
                    No claims with this status.
                  </td>
                </tr>
              )}
              {claims.data?.map((c) => {
                const p = byId.get(c.patientId);
                const open = ['SUBMITTED', 'ACCEPTED', 'PARTIALLY_PAID'].includes(c.status);
                return (
                  <tr
                    key={c.id}
                    className={c.id === claimId ? 'selected' : undefined}
                    onClick={() => navigate(`/claims/${c.id}${params.toString() ? `?${params}` : ''}`)}
                  >
                    <td className="nowrap">
                      <Link to={`/claims/${c.id}${params.toString() ? `?${params}` : ''}`}>{date(c.dateOfService)}</Link>
                    </td>
                    <td className="nowrap">{p ? `${p.lastName}, ${p.firstName}` : '…'}</td>
                    <td>
                      <StatusBadge status={c.status} />
                    </td>
                    <td className="num">{money(c.totalChargeCents)}</td>
                    <td className="num hide-with-panel">{money(c.paidCents)}</td>
                    <td className="num">{open ? money(c.totalChargeCents - c.paidCents) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Outlet context={{ patients: byId, refreshList: claims.reload } satisfies ClaimsOutletContext} />
    </div>
  );
}
