import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { permissions, useAuth } from './auth';
import { Layout } from './components/Layout';
import { Audit } from './pages/Audit';
import { ClaimPanel } from './pages/ClaimPanel';
import { Claims } from './pages/Claims';
import { Login } from './pages/Login';
import { NewClaim } from './pages/NewClaim';
import { Overview } from './pages/Overview';
import { PatientDetail } from './pages/PatientDetail';
import { Patients } from './pages/Patients';

export function App() {
  const { me, loading } = useAuth();
  if (loading) return null;
  if (!me) return <Login />;
  const can = permissions(me.role);
  const home = can.viewReports ? '/overview' : '/patients';

  // Hash routes (/#/claims) so page URLs never collide with API paths (/claims).
  return (
    <HashRouter>
      <Routes>
        <Route element={<Layout />}>
          {can.viewReports && <Route path="/overview" element={<Overview />} />}
          <Route path="/claims/new" element={can.createClaims ? <NewClaim /> : <Navigate to="/claims" replace />} />
          <Route path="/claims" element={<Claims />}>
            <Route path=":claimId" element={<ClaimPanel />} />
          </Route>
          <Route path="/patients" element={<Patients />} />
          <Route path="/patients/:patientId" element={<PatientDetail />} />
          {can.viewAudit && <Route path="/audit" element={<Audit />} />}
          <Route path="*" element={<Navigate to={home} replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
