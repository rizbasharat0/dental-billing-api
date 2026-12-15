import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, Patient } from '../api';
import { ErrorNote, Loading } from '../components/Notice';
import { date } from '../format';
import { useAsync } from '../useAsync';

export function Patients() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const patients = useAsync(
    () => api<Patient[]>(`/patients?limit=200${search ? `&lastName=${encodeURIComponent(search)}` : ''}`),
    [search],
  );
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ firstName: '', lastName: '', dateOfBirth: '' });
  const [error, setError] = useState<string | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const p = await api<Patient>('/patients', { method: 'POST', body: form });
      navigate(`/patients/${p.id}`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="page">
      <header className="page-head row">
        <div>
          <h1>Patients</h1>
          <p className="muted">Register patients and their dental insurance, then check coverage before the visit.</p>
        </div>
        {!adding && (
          <button className="primary" onClick={() => setAdding(true)}>
            Add patient
          </button>
        )}
      </header>

      {adding && (
        <form className="form inline-form" onSubmit={add}>
          <label>First name<input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required /></label>
          <label>Last name<input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required /></label>
          <label>Date of birth<input type="date" value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} required /></label>
          <div className="row-actions">
            <button className="primary">Add patient</button>
            <button type="button" onClick={() => setAdding(false)}>Cancel</button>
          </div>
          <ErrorNote>{error}</ErrorNote>
        </form>
      )}

      <label className="search">
        Find by last name
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Start typing, e.g. Lo" />
      </label>

      <ErrorNote>{patients.error}</ErrorNote>
      {!patients.data ? (
        <Loading what="patients" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Date of birth</th></tr></thead>
            <tbody>
              {patients.data.length === 0 && <tr><td colSpan={2} className="muted">No patients match “{search}”.</td></tr>}
              {patients.data.map((p) => (
                <tr key={p.id} onClick={() => navigate(`/patients/${p.id}`)}>
                  <td><Link to={`/patients/${p.id}`}>{p.lastName}, {p.firstName}</Link></td>
                  <td>{date(p.dateOfBirth)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
