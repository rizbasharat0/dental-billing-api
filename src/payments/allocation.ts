import { assertTransition, statusAfterPayment } from '../claims/claim-state-machine';
import { ClaimStatus } from '../claims/claim-status';

/** Rows as read under SELECT ... FOR UPDATE inside the payment transaction. */
export interface LockedClaim {
  id: string;
  status: ClaimStatus;
  totalChargeCents: number;
  paidCents: number;
}

export interface LockedLine {
  id: string;
  claimId: string;
  chargeCents: number;
  paidCents: number;
}

export interface AllocationRequest {
  amountCents: number;
  allocations: { claimLineId: string; amountCents: number }[];
  deniedClaimIds: string[];
}

export interface AllocationPlan {
  lines: { id: string; paidCents: number }[];
  claims: { id: string; paidCents: number; from: ClaimStatus; to: ClaimStatus }[];
}

/** Domain error; the HTTP layer maps it to 422 Unprocessable Entity. */
export class AllocationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AllocationError';
  }
}

/**
 * Pure function: given the locked rows and the ERA, work out every new
 * balance and status, or throw. No I/O, so it is unit-tested directly.
 * All arithmetic is on integer cents.
 */
export function planAllocation(
  request: AllocationRequest,
  claims: LockedClaim[],
  lines: LockedLine[],
): AllocationPlan {
  const { amountCents, allocations, deniedClaimIds } = request;

  const allocated = allocations.reduce((sum, a) => sum + a.amountCents, 0);
  if (allocated !== amountCents) {
    throw new AllocationError(`Allocations total ${allocated} cents but the payment is ${amountCents} cents`);
  }

  const seen = new Set<string>();
  for (const a of allocations) {
    if (seen.has(a.claimLineId)) throw new AllocationError(`Claim line ${a.claimLineId} appears more than once`);
    seen.add(a.claimLineId);
  }

  const lineById = new Map(lines.map((l) => [l.id, l]));
  const claimById = new Map(claims.map((c) => [c.id, c]));
  const claimDelta = new Map<string, number>();
  const lineUpdates: AllocationPlan['lines'] = [];

  for (const a of allocations) {
    const line = lineById.get(a.claimLineId);
    if (!line) throw new AllocationError(`Claim line ${a.claimLineId} not found`);
    const newPaid = line.paidCents + a.amountCents;
    if (newPaid > line.chargeCents) {
      throw new AllocationError(
        `Over-allocation on claim line ${line.id}: charge ${line.chargeCents}, ` +
          `already paid ${line.paidCents}, posting ${a.amountCents}`,
      );
    }
    lineUpdates.push({ id: line.id, paidCents: newPaid });
    claimDelta.set(line.claimId, (claimDelta.get(line.claimId) ?? 0) + a.amountCents);
  }

  const claimUpdates: AllocationPlan['claims'] = [];
  for (const [claimId, delta] of claimDelta) {
    const claim = claimById.get(claimId);
    if (!claim) throw new AllocationError(`Claim ${claimId} not found`);
    const paidCents = claim.paidCents + delta;
    const to = statusAfterPayment(claim.totalChargeCents, paidCents);
    assertTransition(claim.status, to); // e.g. posting to a DRAFT or PAID claim -> 409
    claimUpdates.push({ id: claimId, paidCents, from: claim.status, to });
  }

  for (const claimId of deniedClaimIds) {
    if (claimDelta.has(claimId)) throw new AllocationError(`Claim ${claimId} cannot be both paid and denied`);
    const claim = claimById.get(claimId);
    if (!claim) throw new AllocationError(`Claim ${claimId} not found`);
    assertTransition(claim.status, ClaimStatus.DENIED);
    claimUpdates.push({ id: claimId, paidCents: claim.paidCents, from: claim.status, to: ClaimStatus.DENIED });
  }

  return { lines: lineUpdates, claims: claimUpdates };
}
