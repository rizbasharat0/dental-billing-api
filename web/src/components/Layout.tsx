import { NavLink, Outlet } from 'react-router-dom';
import { permissions, ROLE_LABEL, useAuth } from '../auth';

export function Layout() {
  const { me, signOut } = useAuth();
  const can = permissions(me?.role);
  if (!me) return null;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span>Dental Billing</span>
        </div>
        <p className="practice">{me.practiceName}</p>
        <nav aria-label="Main">
          {can.viewReports && <NavLink to="/overview">Overview</NavLink>}
          <NavLink to="/claims">Claims</NavLink>
          <NavLink to="/patients">Patients</NavLink>
          {can.viewAudit && <NavLink to="/audit">Audit log</NavLink>}
        </nav>
        <div className="who">
          <p className="who-name">{me.fullName}</p>
          <p className="who-role">{ROLE_LABEL[me.role]}</p>
          <p className="who-email">{me.email}</p>
          <div className="who-actions">
            <button type="button" className="link" onClick={signOut}>
              Sign out
            </button>
            <a href="/docs" target="_blank" rel="noreferrer">
              API docs
            </a>
          </div>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
