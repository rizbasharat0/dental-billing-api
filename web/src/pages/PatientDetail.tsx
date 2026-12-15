import { FormEvent, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, Claim, EligibilityCheck, Patient, Policy } from '../api';
import { ErrorNote, Loading } from '../components/Notice';
import { StatusBadge } from '../components/StatusBadge';
import { date, money } from '../format';
import { sleep, useAsync } from '../useAsync';

const emptyPolicy = { payerId: '', payerName: '', memberId: '', groupNumber: '', effectiveFrom: '', effectiveTo: '' };

export function PatientDetail() {
  const { patientId = '' } = useParams();
  const patient = useAsync(() => api<Patient>(`/patients/${patientId}`), [patientId]);
  const policies = useAsync(() => api<Policy[]>(`/patients/${patientId}/policies`), [patientId]);
  const claims = useAsync(() => api<Claim[]>(`/claims?patientId=${patientId}`), [patientId]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(emptyPolicy);
  const [error, setError] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, EligibilityCheck | 'checking'>>({});

  if (patient.error) return <ErrorNote>{patient.error}</ErrorNote>;
  if (!patient.data) return <Loading what="patient" />;
  const p = patient.data;

  async function addPolicy(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== ''));
      await api(`/patients/${patientId}/policies`, { method: 'POST', body });
      setAdding(false);
      setForm(emptyPolicy);
      policies.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function checkEligibility(policyId: string) {
    setChecks((c) => ({ ...c, [policyId]: 'checking' }));
    try {
      const created = await api<EligibilityCheck>('/eligibility-checks', { method: 'POST', body: { policyId } });
      // The 270/271 runs as a background job; poll until it finishes.
      for (let i = 0; i < 30; i++) {
        const latest = await api<EligibilityCheck>(`/eligibility-checks/${created.id}`);
        if (latest.status !== 'PENDING') {
          setChecks((c) => ({ ...c, [policyId]: latest }));
          return;
        }
        await sleep(1000);
      }
      setChecks((c) => ({ ...c, [policyId]: { ...created, status: 'ERROR', error: 'Still waiting on the payer. Try again in a minute.' } }));
    } catch (e) {
      setChecks((c) => ({ ...c, [policyId]: { id: '', policyId, serviceDate: '', status: 'ERROR', error: (e as Error).message, attempts: 0, response: null } }));
    }
  }

  return (
    <div className="page narrow">
      <p><Link to="/patients">All patients</Link></p>
      <header className="page-head">
        <h1>{p.firstName} {p.lastName}</h1>
        <p className="muted">Born {date(p.dateOfBirth)}</p>
      </header>

      <section>
        <div className="row">
          <h2>Insurance</h2>
          {!adding && <button onClick={() => setAdding(true)}>Add insurance</button>}
        </div>
        {adding && (
          <form className="form inline-form" onSubmit={addPolicy}>
            <label>Payer name<input value={form.payerName} onChange={(e) => setForm({ ...form, payerName: e.target.value })} placeholder="Summit Dental Insurance" required /></label>
            <label>Payer ID<input value={form.payerId} onChange={(e) => setForm({ ...form, payerId: e.target.value })} placeholder="DEMO1" required /></label>
            <label>Member ID<input value={form.memberId} onChange={(e) => setForm({ ...form, memberId: e.target.value })} required /></label>
            <label>Group number<input value={form.groupNumber} onChange={(e) => setForm({ ...form, groupNumber: e.target.value })} /></label>
            <label>Coverage starts<input type="date" value={form.effectiveFrom} onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })} required /></label>
            <label>Coverage ends<input type="date" value={form.effectiveTo} onChange={(e) => setForm({ ...form, effectiveTo: e.target.value })} /></label>
            <div className="row-actions">
              <button className="primary">Save insurance</button>
              <button type="button" onClick={() => setAdding(false)}>Cancel</button>
            </div>
            <ErrorNote>{error}</ErrorNote>
          </form>
        )}
        {policies.data?.length === 0 && !adding && <p className="muted">No insurance on file. Add it before creating a claim.</p>}
        <ul className="policies">
          {policies.data?.map((pol) => {
            const check = checks[pol.id];
            return (
              <li key={pol.id} className="policy">
                <div>
                  <strong>{pol.payerName}</strong>
                  <p className="muted">
                    Member {pol.memberId}
                    {pol.groupNumber ? `, group ${pol.groupNumber}` : ''}. Covered from {date(pol.effectiveFrom)}
                    {pol.effectiveTo ? ` to ${date(pol.effectiveTo)}` : ' with no end date'}.
                  </p>
                  {check && check !== 'checking' && <EligibilityResult check={check} />}
                </div>
                <button onClick={() => checkEligibility(pol.id)} disabled={check === 'checking'}>
                  {check === 'checking' ? 'Checking…' : 'Check eligibility'}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h2>Claims</h2>
        {claims.data?.length === 0 && <p className="muted">No claims for this patient yet.</p>}
        <ul className="plain">
          {claims.data?.map((c) => (
            <li key={c.id}>
              <Link to={`/claims/${c.id}`}>{date(c.dateOfService)}</Link> <StatusBadge status={c.status} /> {money(c.totalChargeCents)}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function EligibilityResult({ check }: { check: EligibilityCheck }) {
  if (check.status === 'ERROR') return <p className="note note-error">Could not check coverage: {check.error}</p>;
  if (check.status === 'INACTIVE')
    return <p className="note note-error">Not covered on {date(check.serviceDate)}. {check.response?.messages.join(' ')}</p>;
  const cov = check.response?.coverage;
  return (
    <p className="note note-ok">
      Covered on {date(check.serviceDate)} by {check.response?.planName}.
      {cov && ` Preventive ${cov.preventivePercent}%, basic ${cov.basicPercent}%, major ${cov.majorPercent}%. ${money(cov.remainingMaximumCents)} of the ${money(cov.annualMaximumCents)} yearly maximum left.`}
    </p>
  );
}
