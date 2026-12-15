import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, Claim, Patient, Policy } from '../api';
import { ErrorNote } from '../components/Notice';
import { CDT_CODES, date, money, toCents } from '../format';
import { useAsync } from '../useAsync';

interface LineDraft {
  cdtCode: string;
  toothNumber: string;
  surface: string;
  charge: string;
}
const emptyLine = (): LineDraft => ({ cdtCode: '', toothNumber: '', surface: '', charge: '' });

export function NewClaim() {
  const navigate = useNavigate();
  const patients = useAsync(() => api<Patient[]>('/patients?limit=200'), []);
  const [patientId, setPatientId] = useState('');
  const policies = useAsync(
    () => (patientId ? api<Policy[]>(`/patients/${patientId}/policies`) : Promise.resolve([])),
    [patientId],
  );
  const [policyId, setPolicyId] = useState('');
  const [dateOfService, setDateOfService] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const cents = lines.map((l) => toCents(l.charge));
  const total = cents.reduce((s, c) => s + (Number.isNaN(c) ? 0 : c), 0);
  const update = (i: number, patch: Partial<LineDraft>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (cents.some((c) => Number.isNaN(c) || c <= 0)) {
      setError('Each line needs a charge in dollars, like 95 or 95.50.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const claim = await api<Claim>('/claims', {
        method: 'POST',
        body: {
          patientId,
          policyId,
          dateOfService,
          lines: lines.map((l, i) => ({
            cdtCode: l.cdtCode.trim().toUpperCase(),
            ...(l.toothNumber.trim() ? { toothNumber: l.toothNumber.trim().toUpperCase() } : {}),
            ...(l.surface.trim() ? { surface: l.surface.trim().toUpperCase() } : {}),
            chargeCents: cents[i],
          })),
        },
      });
      navigate(`/claims/${claim.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="page narrow">
      <header className="page-head">
        <h1>New claim</h1>
        <p className="muted">It is saved as a draft. You submit it to the clearinghouse from the claim.</p>
      </header>

      <form className="form" onSubmit={submit}>
        <div className="grid-2">
          <label>
            Patient
            <select value={patientId} onChange={(e) => (setPatientId(e.target.value), setPolicyId(''))} required>
              <option value="">Choose a patient</option>
              {patients.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.lastName}, {p.firstName} (born {date(p.dateOfBirth)})
                </option>
              ))}
            </select>
          </label>
          <label>
            Insurance
            <select value={policyId} onChange={(e) => setPolicyId(e.target.value)} required disabled={!patientId}>
              <option value="">{patientId && policies.data?.length === 0 ? 'No insurance on file' : 'Choose a policy'}</option>
              {policies.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.payerName}, member {p.memberId} (from {date(p.effectiveFrom)}
                  {p.effectiveTo ? ` to ${date(p.effectiveTo)}` : ''})
                </option>
              ))}
            </select>
          </label>
          <label>
            Date of service
            <input type="date" value={dateOfService} onChange={(e) => setDateOfService(e.target.value)} required />
          </label>
        </div>

        <fieldset>
          <legend>Procedures</legend>
          <datalist id="cdt-codes">
            {Object.entries(CDT_CODES).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </datalist>
          {lines.map((l, i) => (
            <div className="line-row" key={i}>
              <div className="field">
                <label>
                  CDT code
                  <input
                    list="cdt-codes"
                    value={l.cdtCode}
                    onChange={(e) => update(i, { cdtCode: e.target.value })}
                    placeholder="D1110"
                    required
                    pattern="[Dd]\d{4}"
                    aria-describedby={`cdt-hint-${i}`}
                  />
                </label>
                {/* Outside the label so the procedure name is a description, not part of the field's name. */}
                <span id={`cdt-hint-${i}`} className="hint">
                  {CDT_CODES[l.cdtCode.toUpperCase()] ?? ' '}
                </span>
              </div>
              <label>
                Tooth
                <input value={l.toothNumber} onChange={(e) => update(i, { toothNumber: e.target.value })} placeholder="14" />
              </label>
              <label>
                Surface
                <input value={l.surface} onChange={(e) => update(i, { surface: e.target.value })} placeholder="MO" />
              </label>
              <label>
                Charge ($)
                <input inputMode="decimal" value={l.charge} onChange={(e) => update(i, { charge: e.target.value })} placeholder="110.00" required />
              </label>
              {lines.length > 1 && (
                <button type="button" className="link remove" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                  Remove
                </button>
              )}
            </div>
          ))}
          <button type="button" onClick={() => setLines((ls) => [...ls, emptyLine()])}>
            Add procedure
          </button>
        </fieldset>

        <p className="total">Total charge: <strong>{money(total)}</strong></p>
        <ErrorNote>{error}</ErrorNote>
        <div className="row-actions">
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save draft claim'}</button>
          <Link to="/claims" className="button">Cancel</Link>
        </div>
      </form>
    </div>
  );
}
