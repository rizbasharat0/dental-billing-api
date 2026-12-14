import { ClaimSubmission837D, ClearinghouseUnavailableError } from './clearinghouse.client';
import { MockClearinghouse } from './mock-clearinghouse';

const claim = (overrides: Partial<ClaimSubmission837D> = {}): ClaimSubmission837D => ({
  submissionKey: 'claim-1',
  providerNpi: '1234567893',
  payerId: 'DEMO1',
  memberId: 'M100',
  patient: { firstName: 'A', lastName: 'B', dateOfBirth: '1990-01-01' },
  dateOfService: '2026-12-01',
  totalChargeCents: 31_000,
  lines: [
    { lineNumber: 1, cdtCode: 'D1110', toothNumber: null, surface: null, chargeCents: 11_000 },
    { lineNumber: 2, cdtCode: 'D2740', toothNumber: '3', surface: null, chargeCents: 20_000 },
  ],
  ...overrides,
});

describe('MockClearinghouse', () => {
  const make = () => new MockClearinghouse({ latencyMs: 0, failureRate: 0 });

  it('is idempotent on submissionKey', async () => {
    const ch = make();
    const a = await ch.submitClaim(claim());
    const b = await ch.submitClaim(claim());
    expect(a.clearinghouseClaimId).toBe(b.clearinghouseClaimId);
    expect(ch.submissionsByKey.get('claim-1')).toBe(1);
  });

  it('rejects unknown CDT codes on the 277CA', async () => {
    const ch = make();
    const { clearinghouseClaimId } = await ch.submitClaim(
      claim({ lines: [{ lineNumber: 1, cdtCode: 'D9999', toothNumber: null, surface: null, chargeCents: 100 }] }),
    );
    expect(await ch.getClaimAcknowledgement(clearinghouseClaimId)).toMatchObject({ status: 'REJECTED' });
  });

  it('pays 100% preventive and 50% crowns on the 835, in whole cents', async () => {
    const ch = make();
    const era = await ch.getRemittance('CH-X', claim());
    expect(era.lines.map((l) => l.paidCents)).toEqual([11_000, 10_000]);
    expect(era.totalPaidCents).toBe(21_000);
  });

  it('fails on demand so retries can be tested', async () => {
    const ch = make();
    ch.failNext('submit', 1);
    await expect(ch.submitClaim(claim())).rejects.toBeInstanceOf(ClearinghouseUnavailableError);
    await expect(ch.submitClaim(claim())).resolves.toBeDefined();
  });
});
