import { createHash } from 'node:crypto';
import {
  ClaimAcknowledgement277CA,
  ClaimSubmission837D,
  ClearinghouseClient,
  ClearinghouseUnavailableError,
  EligibilityRequest270,
  EligibilityResponse271,
  Remittance835,
  SubmissionReceipt,
} from './clearinghouse.client';

/** A small set of real CDT codes the mock "payer" recognises. Anything else is rejected (277CA). */
export const KNOWN_CDT_CODES = new Set([
  'D0120', 'D0140', 'D0150', 'D0210', 'D0220', 'D0274', 'D0330',
  'D1110', 'D1120', 'D1206', 'D1208', 'D1351',
  'D2140', 'D2150', 'D2330', 'D2391', 'D2392', 'D2740', 'D2750',
  'D3310', 'D3330', 'D4341', 'D4342', 'D4910', 'D7140', 'D7210', 'D9110',
]);

type Operation = 'eligibility' | 'submit' | 'acknowledgement' | 'remittance';

export interface MockClearinghouseOptions {
  latencyMs: number;
  failureRate: number;
}

/**
 * In-memory stand-in for a clearinghouse. Deterministic business outcomes so
 * the demo and tests are predictable:
 *  - member IDs starting with "INACTIVE" are not covered (271 inactive, 277CA rejected)
 *  - member IDs starting with "DENY" are accepted but denied on the 835
 *  - unknown CDT codes are rejected on the 277CA
 *  - the 835 pays 100% preventive/diagnostic, 80% basic, 50% major
 * Plus random latency and random transient failures to exercise job retries.
 */
export class MockClearinghouse implements ClearinghouseClient {
  private readonly acknowledgements = new Map<string, ClaimAcknowledgement277CA>();
  private readonly forcedFailures = new Map<Operation, number>();
  /** How many times each submissionKey was actually sent. Used by tests to prove no double-submits. */
  readonly submissionsByKey = new Map<string, number>();

  constructor(private readonly options: MockClearinghouseOptions) {}

  /** Test hook: make the next `count` calls of an operation fail with a transient error. */
  failNext(operation: Operation, count: number): void {
    this.forcedFailures.set(operation, count);
  }

  async checkEligibility(req: EligibilityRequest270): Promise<EligibilityResponse271> {
    await this.simulateNetwork('eligibility');
    const active = !req.memberId.toUpperCase().startsWith('INACTIVE');
    return {
      traceId: req.traceId,
      payerId: req.payerId,
      memberId: req.memberId,
      active,
      planName: active ? 'Mock Dental PPO' : null,
      coverage: active
        ? {
            preventivePercent: 100,
            basicPercent: 80,
            majorPercent: 50,
            annualMaximumCents: 150_000,
            remainingMaximumCents: 112_500,
            deductibleCents: 5_000,
          }
        : null,
      messages: active ? [] : ['Subscriber not found or coverage terminated'],
    };
  }

  async submitClaim(claim: ClaimSubmission837D): Promise<SubmissionReceipt> {
    await this.simulateNetwork('submit');
    // Same key -> same ID. A duplicate submission is recognised, not re-processed.
    const clearinghouseClaimId = `CH-${createHash('sha256').update(claim.submissionKey).digest('hex').slice(0, 16).toUpperCase()}`;
    if (!this.acknowledgements.has(clearinghouseClaimId)) {
      this.submissionsByKey.set(claim.submissionKey, (this.submissionsByKey.get(claim.submissionKey) ?? 0) + 1);
      this.acknowledgements.set(clearinghouseClaimId, adjudicateFrontEnd(clearinghouseClaimId, claim));
    }
    return { clearinghouseClaimId, receivedAt: new Date().toISOString() };
  }

  async getClaimAcknowledgement(clearinghouseClaimId: string): Promise<ClaimAcknowledgement277CA> {
    await this.simulateNetwork('acknowledgement');
    const ack = this.acknowledgements.get(clearinghouseClaimId);
    if (!ack) throw new ClearinghouseUnavailableError(`No acknowledgement yet for ${clearinghouseClaimId}`);
    return ack;
  }

  async getRemittance(clearinghouseClaimId: string, claim: ClaimSubmission837D): Promise<Remittance835> {
    await this.simulateNetwork('remittance');
    const denied = claim.memberId.toUpperCase().startsWith('DENY');
    const lines = claim.lines.map((line) => {
      const paidCents = denied ? 0 : Math.floor((line.chargeCents * coveragePercent(line.cdtCode)) / 100);
      return {
        lineNumber: line.lineNumber,
        cdtCode: line.cdtCode,
        chargeCents: line.chargeCents,
        paidCents,
        adjustmentCents: line.chargeCents - paidCents,
        // CARC 45: charge exceeds fee schedule; CARC 27: expenses after coverage terminated.
        adjustmentReason: denied ? 'CO-27' : paidCents < line.chargeCents ? 'CO-45' : null,
      };
    });
    return {
      clearinghouseClaimId,
      payerId: claim.payerId,
      traceNumber: `ERA-${clearinghouseClaimId.slice(3, 13)}`,
      paymentDate: new Date().toISOString().slice(0, 10),
      claimStatus: denied ? 'DENIED' : 'PAID',
      denialReason: denied ? 'Coverage terminated before date of service' : null,
      totalPaidCents: lines.reduce((sum, l) => sum + l.paidCents, 0),
      lines,
    };
  }

  private async simulateNetwork(operation: Operation): Promise<void> {
    if (this.options.latencyMs > 0) {
      const jitter = 0.5 + Math.random();
      await new Promise((resolve) => setTimeout(resolve, Math.round(this.options.latencyMs * jitter)));
    }
    const forced = this.forcedFailures.get(operation) ?? 0;
    if (forced > 0) {
      this.forcedFailures.set(operation, forced - 1);
      throw new ClearinghouseUnavailableError(`Simulated ${operation} failure (forced)`);
    }
    if (Math.random() < this.options.failureRate) {
      throw new ClearinghouseUnavailableError(`Simulated ${operation} timeout`);
    }
  }
}

function adjudicateFrontEnd(clearinghouseClaimId: string, claim: ClaimSubmission837D): ClaimAcknowledgement277CA {
  const unknown = claim.lines.find((l) => !KNOWN_CDT_CODES.has(l.cdtCode));
  if (unknown) {
    return { clearinghouseClaimId, status: 'REJECTED', rejectionReason: `Invalid procedure code ${unknown.cdtCode}` };
  }
  if (claim.memberId.toUpperCase().startsWith('INACTIVE')) {
    return { clearinghouseClaimId, status: 'REJECTED', rejectionReason: 'Subscriber not eligible on date of service' };
  }
  return { clearinghouseClaimId, status: 'ACCEPTED', rejectionReason: null };
}

/** Rough coverage tiers by CDT category. */
function coveragePercent(cdtCode: string): number {
  const n = Number(cdtCode.slice(1));
  if (n < 2000) return 100; // D0xxx diagnostic, D1xxx preventive
  if (n >= 2700 && n < 2800) return 50; // crowns
  return 80; // restorative, endo, perio, oral surgery
}
