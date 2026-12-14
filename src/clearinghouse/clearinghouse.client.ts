/**
 * The boundary between this API and a dental clearinghouse.
 *
 * Real clearinghouses speak X12 EDI (270/271 eligibility, 837D claims,
 * 277CA acknowledgements, 835 remittance). Here each transaction is modelled
 * as a JSON shape with the fields this API actually uses. Swapping the mock
 * for a real vendor means writing one class that implements this interface.
 */
export const CLEARINGHOUSE = Symbol('CLEARINGHOUSE');

export interface PatientInfo {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
}

/** 270: "is this member covered on this date?" */
export interface EligibilityRequest270 {
  traceId: string;
  providerNpi: string;
  payerId: string;
  memberId: string;
  patient: PatientInfo;
  serviceDate: string;
}

/** 271: the payer's answer. */
export interface EligibilityResponse271 {
  traceId: string;
  payerId: string;
  memberId: string;
  active: boolean;
  planName: string | null;
  coverage: {
    preventivePercent: number;
    basicPercent: number;
    majorPercent: number;
    annualMaximumCents: number;
    remainingMaximumCents: number;
    deductibleCents: number;
  } | null;
  messages: string[];
}

export interface ClaimLine837D {
  lineNumber: number;
  cdtCode: string;
  toothNumber: string | null;
  surface: string | null;
  chargeCents: number;
}

/** 837D: a dental claim. submissionKey makes submission idempotent. */
export interface ClaimSubmission837D {
  submissionKey: string;
  providerNpi: string;
  payerId: string;
  memberId: string;
  patient: PatientInfo;
  dateOfService: string;
  totalChargeCents: number;
  lines: ClaimLine837D[];
}

export interface SubmissionReceipt {
  clearinghouseClaimId: string;
  receivedAt: string;
}

/** 277CA: was the claim accepted into the payer's system, or rejected up front? */
export interface ClaimAcknowledgement277CA {
  clearinghouseClaimId: string;
  status: 'ACCEPTED' | 'REJECTED';
  rejectionReason: string | null;
}

export interface RemittanceLine835 {
  lineNumber: number;
  cdtCode: string;
  chargeCents: number;
  paidCents: number;
  adjustmentCents: number;
  adjustmentReason: string | null;
}

/** 835: what the payer paid (or denied), line by line. */
export interface Remittance835 {
  clearinghouseClaimId: string;
  payerId: string;
  traceNumber: string;
  paymentDate: string;
  claimStatus: 'PAID' | 'DENIED';
  denialReason: string | null;
  totalPaidCents: number;
  lines: RemittanceLine835[];
}

/** Thrown for transient failures (timeouts, 5xx). Jobs retry these. */
export class ClearinghouseUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClearinghouseUnavailableError';
  }
}

export interface ClearinghouseClient {
  checkEligibility(request: EligibilityRequest270): Promise<EligibilityResponse271>;
  /** Must be idempotent: the same submissionKey always returns the same receipt. */
  submitClaim(claim: ClaimSubmission837D): Promise<SubmissionReceipt>;
  getClaimAcknowledgement(clearinghouseClaimId: string): Promise<ClaimAcknowledgement277CA>;
  /**
   * Returns the payer's 835 for an accepted claim. A real clearinghouse delivers
   * 835 files on its own schedule; the mock adjudicates on demand.
   */
  getRemittance(clearinghouseClaimId: string, claim: ClaimSubmission837D): Promise<Remittance835>;
}
