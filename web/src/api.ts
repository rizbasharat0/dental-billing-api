/** Thin fetch wrapper: JSON in/out, bearer token, readable errors. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const TOKEN_KEY = 'dental-billing-token';
let token: string | null = sessionStorage.getItem(TOKEN_KEY);

export function setToken(value: string | null) {
  token = value;
  if (value) sessionStorage.setItem(TOKEN_KEY, value);
  else sessionStorage.removeItem(TOKEN_KEY);
}
export const hasToken = () => token !== null;

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 401 && token) {
    setToken(null);
    window.dispatchEvent(new Event('auth:expired'));
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const message = data?.message;
    throw new ApiError(res.status, Array.isArray(message) ? message.join('; ') : (message ?? res.statusText));
  }
  return data as T;
}

export type Role = 'ADMIN' | 'BILLER' | 'FRONT_DESK';
export type ClaimStatus = 'DRAFT' | 'SUBMITTED' | 'ACCEPTED' | 'REJECTED' | 'PAID' | 'PARTIALLY_PAID' | 'DENIED';

export interface Me {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  practiceId: string;
  practiceName: string;
}
export interface Patient {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
}
export interface Policy {
  id: string;
  patientId: string;
  payerId: string;
  payerName: string;
  memberId: string;
  groupNumber: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
}
export interface ClaimLine {
  id: string;
  lineNumber: number;
  cdtCode: string;
  toothNumber: string | null;
  surface: string | null;
  chargeCents: number;
  paidCents: number;
}
export interface Claim {
  id: string;
  patientId: string;
  policyId: string;
  status: ClaimStatus;
  dateOfService: string;
  totalChargeCents: number;
  paidCents: number;
  clearinghouseClaimId: string | null;
  rejectionReason: string | null;
  submissionAttempts: number;
  submittedAt: string | null;
  createdAt: string;
  lines?: ClaimLine[];
}
export interface AgingBuckets {
  days0To30Cents: number;
  days31To60Cents: number;
  days61To90Cents: number;
  days90PlusCents: number;
  totalCents: number;
  claimCount: number;
}
export interface AgingReport {
  asOf: string;
  totals: AgingBuckets;
  byPayer: (AgingBuckets & { payerName: string })[];
}
export interface EligibilityCheck {
  id: string;
  policyId: string;
  serviceDate: string;
  status: 'PENDING' | 'ACTIVE' | 'INACTIVE' | 'ERROR';
  error: string | null;
  attempts: number;
  response: {
    planName: string | null;
    messages: string[];
    coverage: {
      preventivePercent: number;
      basicPercent: number;
      majorPercent: number;
      annualMaximumCents: number;
      remainingMaximumCents: number;
      deductibleCents: number;
    } | null;
  } | null;
}
export interface Remittance {
  remittance835: {
    traceNumber: string;
    claimStatus: 'PAID' | 'DENIED';
    denialReason: string | null;
    totalPaidCents: number;
    lines: { lineNumber: number; cdtCode: string; chargeCents: number; paidCents: number; adjustmentReason: string | null }[];
  };
  suggestedPayment: {
    payerName: string;
    traceNumber: string;
    receivedOn: string;
    amountCents: number;
    allocations: { claimLineId: string; amountCents: number }[];
    deniedClaimIds: string[];
  };
}
export interface AuditEntry {
  id: string;
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown>;
  createdAt: string;
}
