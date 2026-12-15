import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { api, hasToken, Me, Role, setToken } from './api';

interface AuthState {
  me: Me | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(hasToken());

  useEffect(() => {
    if (hasToken()) {
      api<Me>('/auth/me')
        .then(setMe)
        .catch(() => setToken(null))
        .finally(() => setLoading(false));
    }
    const expired = () => setMe(null);
    window.addEventListener('auth:expired', expired);
    return () => window.removeEventListener('auth:expired', expired);
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const res = await api<{ accessToken: string }>('/auth/login', { method: 'POST', body: { email, password } });
    setToken(res.accessToken);
    setMe(await api<Me>('/auth/me'));
  }, []);

  const signOut = useCallback(() => {
    setToken(null);
    setMe(null);
    // The next person to sign in starts on their own home page, not this user's last page.
    window.location.hash = '#/';
  }, []);

  return <AuthContext.Provider value={{ me, loading, signIn, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}

/** What each role may do. Mirrors the @Roles guards on the API; the API still enforces them. */
export function permissions(role: Role | undefined) {
  const billing = role === 'ADMIN' || role === 'BILLER';
  return {
    viewReports: billing,
    createClaims: billing,
    submitClaims: billing,
    postPayments: billing,
    viewAudit: role === 'ADMIN',
  };
}

export const ROLE_LABEL: Record<Role, string> = { ADMIN: 'Admin', BILLER: 'Biller', FRONT_DESK: 'Front desk' };
