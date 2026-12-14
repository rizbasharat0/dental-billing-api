import { InvalidClaimTransitionError } from '../claims/claim-state-machine';
import { ClaimStatus as S } from '../claims/claim-status';
import { AllocationError, LockedClaim, LockedLine, planAllocation } from './allocation';

const claim = (id: string, status: S, total: number, paid = 0): LockedClaim => ({
  id,
  status,
  totalChargeCents: total,
  paidCents: paid,
});
const line = (id: string, claimId: string, charge: number, paid = 0): LockedLine => ({
  id,
  claimId,
  chargeCents: charge,
  paidCents: paid,
});

describe('planAllocation', () => {
  const claims = [claim('c1', S.ACCEPTED, 30_000), claim('c2', S.ACCEPTED, 5_000)];
  const lines = [line('l1', 'c1', 10_000), line('l2', 'c1', 20_000), line('l3', 'c2', 5_000)];

  it('pays a claim in full', () => {
    const plan = planAllocation(
      { amountCents: 30_000, allocations: [{ claimLineId: 'l1', amountCents: 10_000 }, { claimLineId: 'l2', amountCents: 20_000 }], deniedClaimIds: [] },
      claims,
      lines,
    );
    expect(plan.lines).toEqual([{ id: 'l1', paidCents: 10_000 }, { id: 'l2', paidCents: 20_000 }]);
    expect(plan.claims).toEqual([{ id: 'c1', paidCents: 30_000, from: S.ACCEPTED, to: S.PAID }]);
  });

  it('marks a claim PARTIALLY_PAID and adds to what was already paid', () => {
    const plan = planAllocation(
      { amountCents: 1, allocations: [{ claimLineId: 'l1', amountCents: 1 }], deniedClaimIds: [] },
      [claim('c1', S.PARTIALLY_PAID, 30_000, 8_000)],
      [line('l1', 'c1', 10_000, 8_000)],
    );
    expect(plan.lines).toEqual([{ id: 'l1', paidCents: 8_001 }]);
    expect(plan.claims[0]).toMatchObject({ paidCents: 8_001, to: S.PARTIALLY_PAID });
  });

  it('splits one payment across several claims', () => {
    const plan = planAllocation(
      { amountCents: 15_000, allocations: [{ claimLineId: 'l1', amountCents: 10_000 }, { claimLineId: 'l3', amountCents: 5_000 }], deniedClaimIds: [] },
      claims,
      lines,
    );
    expect(plan.claims).toEqual([
      { id: 'c1', paidCents: 10_000, from: S.ACCEPTED, to: S.PARTIALLY_PAID },
      { id: 'c2', paidCents: 5_000, from: S.ACCEPTED, to: S.PAID },
    ]);
  });

  it('allows posting exactly up to the line charge but not one cent over', () => {
    const exact = { amountCents: 10_000, allocations: [{ claimLineId: 'l1', amountCents: 10_000 }], deniedClaimIds: [] };
    expect(() => planAllocation(exact, claims, lines)).not.toThrow();
    const over = { amountCents: 10_001, allocations: [{ claimLineId: 'l1', amountCents: 10_001 }], deniedClaimIds: [] };
    expect(() => planAllocation(over, claims, lines)).toThrow(/Over-allocation/);
  });

  it('counts what is already paid when checking over-allocation', () => {
    expect(() =>
      planAllocation(
        { amountCents: 2_001, allocations: [{ claimLineId: 'l1', amountCents: 2_001 }], deniedClaimIds: [] },
        [claim('c1', S.PARTIALLY_PAID, 30_000, 8_000)],
        [line('l1', 'c1', 10_000, 8_000)],
      ),
    ).toThrow(AllocationError);
  });

  it('rejects a payment whose allocations do not add up', () => {
    expect(() =>
      planAllocation({ amountCents: 10_000, allocations: [{ claimLineId: 'l1', amountCents: 9_999 }], deniedClaimIds: [] }, claims, lines),
    ).toThrow(/total 9999 cents but the payment is 10000/);
  });

  it('rejects the same line twice in one payment', () => {
    expect(() =>
      planAllocation(
        { amountCents: 2, allocations: [{ claimLineId: 'l1', amountCents: 1 }, { claimLineId: 'l1', amountCents: 1 }], deniedClaimIds: [] },
        claims,
        lines,
      ),
    ).toThrow(/more than once/);
  });

  it('refuses to pay a claim that is not ACCEPTED or PARTIALLY_PAID', () => {
    for (const status of [S.DRAFT, S.SUBMITTED, S.REJECTED, S.PAID, S.DENIED]) {
      expect(() =>
        planAllocation(
          { amountCents: 1, allocations: [{ claimLineId: 'l1', amountCents: 1 }], deniedClaimIds: [] },
          [claim('c1', status, 30_000)],
          [line('l1', 'c1', 10_000)],
        ),
      ).toThrow(InvalidClaimTransitionError);
    }
  });

  it('denies an ACCEPTED claim with a zero-dollar ERA', () => {
    const plan = planAllocation({ amountCents: 0, allocations: [], deniedClaimIds: ['c2'] }, claims, lines);
    expect(plan.claims).toEqual([{ id: 'c2', paidCents: 0, from: S.ACCEPTED, to: S.DENIED }]);
  });

  it('cannot deny a partially paid claim, or pay and deny the same claim', () => {
    expect(() =>
      planAllocation({ amountCents: 0, allocations: [], deniedClaimIds: ['c1'] }, [claim('c1', S.PARTIALLY_PAID, 30_000, 1)], lines),
    ).toThrow(InvalidClaimTransitionError);
    expect(() =>
      planAllocation({ amountCents: 1, allocations: [{ claimLineId: 'l1', amountCents: 1 }], deniedClaimIds: ['c1'] }, claims, lines),
    ).toThrow(/both paid and denied/);
  });

  it('never produces fractional cents', () => {
    const plan = planAllocation(
      { amountCents: 3_333, allocations: [{ claimLineId: 'l1', amountCents: 1_111 }, { claimLineId: 'l2', amountCents: 2_222 }], deniedClaimIds: [] },
      claims,
      lines,
    );
    for (const l of plan.lines) expect(Number.isInteger(l.paidCents)).toBe(true);
    expect(plan.claims[0].paidCents).toBe(3_333);
  });
});
