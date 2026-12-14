import { assertTransition, canTransition, InvalidClaimTransitionError, statusAfterPayment } from './claim-state-machine';
import { ClaimStatus as S } from './claim-status';

describe('claim state machine', () => {
  const allowed: [S, S][] = [
    [S.DRAFT, S.SUBMITTED],
    [S.SUBMITTED, S.ACCEPTED],
    [S.SUBMITTED, S.REJECTED],
    [S.ACCEPTED, S.PAID],
    [S.ACCEPTED, S.PARTIALLY_PAID],
    [S.ACCEPTED, S.DENIED],
    [S.PARTIALLY_PAID, S.PAID],
    [S.PARTIALLY_PAID, S.PARTIALLY_PAID],
  ];

  it.each(allowed)('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
    expect(() => assertTransition(from, to)).not.toThrow();
  });

  it('rejects every transition not explicitly allowed', () => {
    const all = Object.values(S);
    for (const from of all) {
      for (const to of all) {
        const isAllowed = allowed.some(([f, t]) => f === from && t === to);
        expect(canTransition(from, to)).toBe(isAllowed);
      }
    }
  });

  it.each([S.REJECTED, S.PAID, S.DENIED])('%s is terminal', (status) => {
    for (const to of Object.values(S)) expect(canTransition(status, to)).toBe(false);
  });

  it('throws a typed error carrying both statuses', () => {
    expect(() => assertTransition(S.DRAFT, S.PAID)).toThrow(InvalidClaimTransitionError);
    expect(() => assertTransition(S.DRAFT, S.PAID)).toThrow(
      expect.objectContaining({ from: S.DRAFT, to: S.PAID }),
    );
  });

  it('derives PAID vs PARTIALLY_PAID from cents', () => {
    expect(statusAfterPayment(10_000, 10_000)).toBe(S.PAID);
    expect(statusAfterPayment(10_000, 9_999)).toBe(S.PARTIALLY_PAID);
    expect(statusAfterPayment(10_000, 1)).toBe(S.PARTIALLY_PAID);
  });
});
