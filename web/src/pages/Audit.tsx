import { api, AuditEntry } from '../api';
import { ErrorNote, Loading } from '../components/Notice';
import { dateTime } from '../format';
import { useAsync } from '../useAsync';

/** "claim.status_changed" to "Claim status changed". */
const readable = (action: string) => {
  const text = action.replace(/[._]/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function Audit() {
  const log = useAsync(() => api<AuditEntry[]>('/audit-log?limit=100'), []);
  return (
    <div className="page">
      <header className="page-head">
        <h1>Audit log</h1>
        <p className="muted">The latest 100 changes in this practice. Entries by the background workers show as System.</p>
      </header>
      <ErrorNote>{log.error}</ErrorNote>
      {!log.data ? (
        <Loading what="the audit log" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>What happened</th><th>By</th><th>Details</th></tr></thead>
            <tbody>
              {log.data.map((e) => (
                <tr key={e.id}>
                  <td className="nowrap">{dateTime(e.createdAt)}</td>
                  <td>{readable(e.action)}</td>
                  <td>{e.userId ? 'Staff' : 'System'}</td>
                  <td className="details">
                    {Object.entries(e.details).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
