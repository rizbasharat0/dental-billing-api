import { ClaimStatus } from './claim-status';

/**
 * The only legal moves of a claim. Everything not listed is rejected.
 *
 *   DRAFT -> SUBMITTED -> ACCEPTED -> PAID | PARTIALLY_PAID | DENIED
 *                      -> REJECTED
 *   PARTIALLY_PAID -> PAID | PARTIALLY_PAID   (a later ERA pays more)
 *
 * REJECTED, PAID and DENIED are terminal.
 */
const TRANSITIONS: Readonly<Record<ClaimStatus, readonly ClaimStatus[]>> = {
  [ClaimStatus.DRAFT]: [ClaimStatus.SUBMITTED],
  [ClaimStatus.SUBMITTED]: [ClaimStatus.ACCEPTED, ClaimStatus.REJECTED],
  [ClaimStatus.ACCEPTED]: [ClaimStatus.PAID, ClaimStatus.PARTIALLY_PAID, ClaimStatus.DENIED],
  [ClaimStatus.PARTIALLY_PAID]: [ClaimStatus.PAID, ClaimStatus.PARTIALLY_PAID],
  [ClaimStatus.REJECTED]: [],
  [ClaimStatus.PAID]: [],
  [ClaimStatus.DENIED]: [],
};

/** Domain error; the HTTP layer maps it to 409 Conflict. */
export class InvalidClaimTransitionError extends Error {
  constructor(
    readonly from: ClaimStatus,
    readonly to: ClaimStatus,
  ) {
    super(`Claim cannot move from ${from} to ${to}`);
    this.name = 'InvalidClaimTransitionError';
  }
}

export function canTransition(from: ClaimStatus, to: ClaimStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: ClaimStatus, to: ClaimStatus): void {
  if (!canTransition(from, to)) throw new InvalidClaimTransitionError(from, to);
}

/** After money is posted: fully paid or still partly open. */
export function statusAfterPayment(totalChargeCents: number, paidCents: number): ClaimStatus {
  return paidCents >= totalChargeCents ? ClaimStatus.PAID : ClaimStatus.PARTIALLY_PAID;
}
