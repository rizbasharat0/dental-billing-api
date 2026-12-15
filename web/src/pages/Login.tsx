import { FormEvent, useState } from 'react';
import { useAuth } from '../auth';

const DEMO_PASSWORD = 'DemoPass123!';
const DEMO_USERS = [
  { practice: 'Bright Smile Dental', users: ['admin', 'biller', 'frontdesk'], domain: 'brightsmile.demo' },
  { practice: 'Lakeside Family Dentistry', users: ['admin', 'biller', 'frontdesk'], domain: 'lakeside.demo' },
];
const ROLE_NAME: Record<string, string> = { admin: 'Admin', biller: 'Biller', frontdesk: 'Front desk' };

export function Login() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function go(e: string, p: string) {
    setBusy(true);
    setError(null);
    try {
      await signIn(e, p);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void go(email, password);
  }

  return (
    <div className="login">
      <section className="login-intro">
        <div className="brand brand-large">
          <span className="brand-mark" aria-hidden="true" />
          <span>Dental Billing</span>
        </div>
        <h1>Claims, eligibility and payments for dental practices.</h1>
        <p>
          A portfolio project by Rizwan Basharat Ali. Every practice, patient and payer here is made up,
          and claims go to a simulated clearinghouse, not a real one.
        </p>
        <p>
          <a href="https://github.com/rizbasharat0/dental-billing-api">Source on GitHub</a> and{' '}
          <a href="/docs">API docs</a>
        </p>
      </section>

      <section className="login-panel">
        <h2>Sign in</h2>
        <form onSubmit={submit} className="form">
          <label>
            Email
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label>
            Password
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          <button className="primary" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          {error && (
            <p className="note note-error" role="alert">
              {error}
            </p>
          )}
        </form>

        <h3>Or pick a demo user</h3>
        <p className="muted">Each role sees what that person would at a real front desk or billing office.</p>
        {DEMO_USERS.map((group) => (
          <div key={group.domain} className="demo-group">
            <p className="demo-practice">{group.practice}</p>
            <div className="demo-buttons">
              {group.users.map((u) => (
                <button key={u} type="button" disabled={busy} onClick={() => go(`${u}@${group.domain}`, DEMO_PASSWORD)}>
                  {ROLE_NAME[u]}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
