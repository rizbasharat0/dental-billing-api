import { useState } from 'react';
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { api, Claim, Policy, Remittance } from '../api';
import { permissions, useAuth } from '../auth';
import { ClaimRail } from '../components/ClaimRail';
import { ErrorNote, Loading } from '../components/Notice';
import { StatusBadge } from '../components/StatusBadge';
import { ADJUSTMENT_REASON, CDT_CODES, date, money } from '../format';
import { sleep, useAsync } from '../useAsync';
import type { ClaimsOutletContext } from './Claims';

export function ClaimPanel() {
  const { claimId = '' } = useParams();
  const [params] = useSearchParams();
  const { patients, refreshList } = useOutletContext<ClaimsOutletContext>();
  const { me } = useAuth();
  const can = permissions(me?.role);

  const claim = useAsync(() => api<Claim>(`/claims/${claimId}`), [claimId]);
  const policy = useAsync(
    () =>
      claim.data
        ? api<Policy[]>(`/patients/${claim.data.patientId}/policies`).then(
            (list) => list.find((p) => p.id === claim.data?.policyId) ?? null,
          )
        : Promise.resolve(null),
    [claim.data?.policyId],
  );

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [era, setEra] = useState<Remittance | null>(null);
  // One key per payment attempt: a retry after a network error reuses it, so the payment posts once.
  const [paymentKey, setPaymentKey] = useState(() => crypto.randomUUID());

  const close = `/claims${params.toString() ? `?${params}` : ''}`;
  if (claim.error) return <aside className="panel"><Link to={close}>Close</Link><ErrorNote>{claim.error}</ErrorNote></aside>;
  if (!claim.data) return <aside className="panel"><Loading what="claim" /></aside>;
  const c = claim.data;
  const patient = patients.get(c.patientId);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
      claim.reload();
      refreshList();
    }
  }

  const submit = () =>
    run('Submitting to the clearinghouse…', async () => {
      await api(`/claims/${c.id}/submit`, { method: 'POST' });
      // The clearinghouse answers asynchronously (BullMQ job); wait for the 277CA.
      for (let i = 0; i < 20; i++) {
        await sleep(1000);
        const latest = await api<Claim>(`/claims/${c.id}`);
        if (latest.status !== 'SUBMITTED') return;
      }
    });

  const fetchEra = () =>
    run('Fetching the remittance…', async () => {
      setEra(await api<Remittance>(`/claims/${c.id}/remittance`));
    });

  const postPayment = () =>
    run('Posting payment…', async () => {
      if (!era) return;
      await api('/payments', { method: 'POST', body: era.suggestedPayment, headers: { 'Idempotency-Key': paymentKey } });
      setEra(null);
      setPaymentKey(crypto.randomUUID());
    });

  const denied = era?.remittance835.claimStatus === 'DENIED';
  const nothingToPost = !!era && !denied && era.suggestedPayment.amountCents === 0;

  return (
    <aside className="panel" aria-label="Claim details">
      <div className="panel-head">
        <div>
          <h2>{patient ? `${patient.firstName} ${patient.lastName}` : 'Claim'}</h2>
          <p className="muted">
            Seen {date(c.dateOfService)}
            {policy.data ? `, billed to ${policy.data.payerName} (member ${policy.data.memberId})` : ''}
          </p>
        </div>
        <Link to={close} className="close" aria-label="Close claim details">
          Close
        </Link>
      </div>

      <ClaimRail status={c.status} />

      <dl className="facts">
        <div><dt>Status</dt><dd><StatusBadge status={c.status} /></dd></div>
        <div><dt>Charged</dt><dd>{money(c.totalChargeCents)}</dd></div>
        <div><dt>Paid</dt><dd>{money(c.paidCents)}</dd></div>
        {c.clearinghouseClaimId && <div className="wide"><dt>Clearinghouse ID</dt><dd>{c.clearinghouseClaimId}</dd></div>}
        {c.submissionAttempts > 1 && <div><dt>Send attempts</dt><dd>{c.submissionAttempts}</dd></div>}
      </dl>
      {c.rejectionReason && <p className="note note-error">Rejected: {c.rejectionReason}</p>}

      <table className="lines">
        <thead>
          <tr><th>Procedure</th><th>Tooth</th><th className="num">Charged</th><th className="num">Paid</th></tr>
        </thead>
        <tbody>
          {c.lines?.map((l) => (
            <tr key={l.id}>
              <td>
                <strong>{l.cdtCode}</strong> <span className="muted">{CDT_CODES[l.cdtCode] ?? 'Unknown code'}</span>
              </td>
              <td>{[l.toothNumber, l.surface].filter(Boolean).join(' ') || '–'}</td>
              <td className="num">{money(l.chargeCents)}</td>
              <td className="num">{money(l.paidCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="actions">
        {busy && <p className="muted" aria-live="polite">{busy}</p>}
        <ErrorNote>{error}</ErrorNote>

        {c.status === 'DRAFT' && can.submitClaims && (
          <button className="primary" onClick={submit} disabled={!!busy}>Submit to clearinghouse</button>
        )}
        {c.status === 'DRAFT' && !can.submitClaims && <p className="muted">A biller submits this claim.</p>}
        {c.status === 'SUBMITTED' && (
          <p className="muted">
            Waiting for the clearinghouse to accept it.{' '}
            <button className="link" onClick={() => claim.reload()}>Check again</button>
          </p>
        )}

        {['ACCEPTED', 'PARTIALLY_PAID'].includes(c.status) && can.postPayments && !era && (
          <button className="primary" onClick={fetchEra} disabled={!!busy}>Get remittance (ERA)</button>
        )}

        {era && (
          <div className="era">
            <h3>{denied ? 'The payer denied this claim' : `${era.suggestedPayment.payerName} is paying ${money(era.suggestedPayment.amountCents)}`}</h3>
            <p className="muted">
              ERA {era.remittance835.traceNumber}
              {denied && era.remittance835.denialReason ? `: ${era.remittance835.denialReason}` : ''}
            </p>
            {!denied && (
              <ul>
                {era.remittance835.lines.map((l) => (
                  <li key={l.lineNumber}>
                    {l.cdtCode}: {money(l.paidCents)} of {money(l.chargeCents)}
                    {l.adjustmentReason ? (
                      <span className="muted">
                        {' '}
                        ({l.adjustmentReason}: {ADJUSTMENT_REASON[l.adjustmentReason] ?? 'adjusted'})
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            <div className="row-actions">
              {nothingToPost && <p className="muted">This ERA has nothing left to post on this claim.</p>}
              <button className="primary" onClick={postPayment} disabled={!!busy || nothingToPost}>
                {denied ? 'Record denial' : `Post ${money(era.suggestedPayment.amountCents)}`}
              </button>
              <button onClick={() => setEra(null)} disabled={!!busy}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
