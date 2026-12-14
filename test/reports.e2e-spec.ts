import { addDays, bearer, createApp, createPatientWithPolicy, createPractice, insertClaim, PracticeFixture, TestContext } from './helpers';

describe('GET /reports/ar-aging (e2e)', () => {
  let t: TestContext;
  let p: PracticeFixture;
  const asOf = '2026-12-01';

  beforeAll(async () => {
    t = await createApp();
    p = await createPractice(t, 'aging');
    const other = await createPractice(t, 'aging-other');
    const refs = await createPatientWithPolicy(t, p);
    const add = (daysOld: number, cents: number, status = 'ACCEPTED', paidCents = 0, practice = p, r = refs) =>
      insertClaim(t, practice.id, { ...r, createdBy: practice.users.BILLER.id }, {
        status,
        dateOfService: addDays(asOf, -daysOld),
        lineCharges: [cents],
        paidCents,
      });

    // Each age gets a distinct power of two, so every bucket total identifies exactly which claims landed in it.
    await add(0, 1);
    await add(30, 2);
    await add(31, 4);
    await add(60, 8);
    await add(61, 16);
    await add(90, 32);
    await add(91, 64);
    await add(400, 128, 'SUBMITTED');
    await add(10, 1_000, 'PARTIALLY_PAID', 744); // only the 256 balance counts

    // None of these are A/R:
    await add(5, 10_000, 'DRAFT');
    await add(5, 10_000, 'REJECTED');
    await add(5, 10_000, 'DENIED');
    await add(5, 10_000, 'PAID', 10_000);
    await add(-1, 10_000); // after the as-of date
    await add(5, 10_000, 'ACCEPTED', 0, other, await createPatientWithPolicy(t, other)); // other tenant
  });
  afterAll(() => t.close());

  it('puts each claim in the right bucket at the edges (30/31, 60/61, 90/91)', async () => {
    const res = await t.http().get(`/reports/ar-aging?asOf=${asOf}`).set(bearer(p.users.BILLER.token)).expect(200);
    expect(res.body.asOf).toBe(asOf);
    expect(res.body.totals).toEqual({
      days0To30Cents: 1 + 2 + 256,
      days31To60Cents: 4 + 8,
      days61To90Cents: 16 + 32,
      days90PlusCents: 64 + 128,
      totalCents: 511,
      claimCount: 9,
    });
    expect(res.body.byPayer).toHaveLength(1);
  });

  it('validates asOf', async () => {
    await t.http().get('/reports/ar-aging?asOf=12/01/2026').set(bearer(p.users.BILLER.token)).expect(400);
  });

  it('the report query can use the partial covering index', async () => {
    // A test-sized table favours a seq scan, so disable that on one connection to
    // prove the index matches the query's predicate. Real plans: docs/QUERY_PLANS.md.
    const runner = t.db.createQueryRunner();
    try {
      await runner.query('SET enable_seqscan = off');
      const plan = await runner.query(
        `EXPLAIN (FORMAT JSON) SELECT date_of_service FROM claims
          WHERE practice_id = $1 AND status IN ('SUBMITTED','ACCEPTED','PARTIALLY_PAID') AND date_of_service <= $2`,
        [p.id, asOf],
      );
      expect(JSON.stringify(plan)).toContain('claims_ar_aging_idx');
    } finally {
      await runner.query('RESET enable_seqscan');
      await runner.release();
    }
  });
});
