import { addDays, bearer, createApp, createPatientWithPolicy, createPractice, PracticeFixture, TestContext, waitFor } from './helpers';

describe('claims and eligibility (e2e)', () => {
  let t: TestContext;
  let p: PracticeFixture;
  let auth: { Authorization: string };
  let today: string;

  beforeAll(async () => {
    t = await createApp();
    // Pacific/Kiritimati is UTC+14: "today" there is often tomorrow in UTC,
    // which is exactly the case a naive UTC check gets wrong.
    p = await createPractice(t, 'claims', 'Pacific/Kiritimati');
    auth = bearer(p.users.BILLER.token);
    [{ today }] = await t.db.query(`SELECT to_char((now() AT TIME ZONE 'Pacific/Kiritimati')::date, 'YYYY-MM-DD') AS today`);
  });
  afterAll(() => t.close());

  const createClaim = (refs: { patientId: string; policyId: string }, dateOfService: string, cdtCode = 'D1110') =>
    t.http().post('/claims').set(auth).send({ ...refs, dateOfService, lines: [{ cdtCode, chargeCents: 12_345 }] });

  const getClaim = async (id: string) => (await t.http().get(`/claims/${id}`).set(auth).expect(200)).body;

  describe('validation', () => {
    it('accepts a date of service of "today" in the practice time zone, and rejects tomorrow', async () => {
      const refs = await createPatientWithPolicy(t, p);
      await createClaim(refs, today).expect(201);
      const res = await createClaim(refs, addDays(today, 1)).expect(422);
      expect(res.body.message).toMatch(/future/);
    });

    it('rejects a date of service outside the policy effective dates', async () => {
      const refs = await createPatientWithPolicy(t, p, { effectiveFrom: '2026-01-01', effectiveTo: '2026-03-31' });
      await createClaim(refs, '2026-01-01').expect(201); // first day: inside
      await createClaim(refs, '2026-03-31').expect(201); // last day: inside
      await createClaim(refs, '2025-12-31').expect(422);
      await createClaim(refs, '2026-04-01').expect(422);
    });

    it('rejects a policy that belongs to a different patient', async () => {
      const one = await createPatientWithPolicy(t, p);
      const two = await createPatientWithPolicy(t, p);
      await createClaim({ patientId: one.patientId, policyId: two.policyId }, '2026-06-01').expect(422);
    });

    it('validates CDT codes and integer cents', async () => {
      const refs = await createPatientWithPolicy(t, p);
      await createClaim(refs, '2026-06-01', 'X1110').expect(400);
      await t.http().post('/claims').set(auth).send({ ...refs, dateOfService: '2026-06-01', lines: [{ cdtCode: 'D1110', chargeCents: 10.5 }] }).expect(400);
      await t.http().post('/claims').set(auth).send({ ...refs, dateOfService: '2026-06-01', lines: [] }).expect(400);
    });

    it('stores the total as the sum of line charges', async () => {
      const refs = await createPatientWithPolicy(t, p);
      const res = await t
        .http()
        .post('/claims')
        .set(auth)
        .send({ ...refs, dateOfService: '2026-06-01', lines: [{ cdtCode: 'D0120', chargeCents: 6_500 }, { cdtCode: 'D1110', chargeCents: 11_000 }] })
        .expect(201);
      expect(res.body.totalChargeCents).toBe(17_500);
      expect(res.body.lines.map((l: { lineNumber: number }) => l.lineNumber)).toEqual([1, 2]);
    });
  });

  describe('submission pipeline (BullMQ + mock clearinghouse)', () => {
    it('DRAFT -> SUBMITTED -> ACCEPTED, and a second submit is 409', async () => {
      const refs = await createPatientWithPolicy(t, p);
      const { body: claim } = await createClaim(refs, '2026-06-01').expect(201);
      const submitted = await t.http().post(`/claims/${claim.id}/submit`).set(auth).expect(202);
      expect(submitted.body.status).toBe('SUBMITTED');
      await t.http().post(`/claims/${claim.id}/submit`).set(auth).expect(409);
      const done = await waitFor(async () => {
        const c = await getClaim(claim.id);
        return c.status === 'ACCEPTED' && c;
      });
      expect(done.clearinghouseClaimId).toMatch(/^CH-/);
    });

    it('retries transient failures with backoff and never submits twice', async () => {
      const refs = await createPatientWithPolicy(t, p);
      const { body: claim } = await createClaim(refs, '2026-06-01').expect(201);
      // The 837D goes through, then the 277CA lookup fails twice.
      t.clearinghouse.failNext('acknowledgement', 2);
      await t.http().post(`/claims/${claim.id}/submit`).set(auth).expect(202);
      const done = await waitFor(async () => {
        const c = await getClaim(claim.id);
        return c.status === 'ACCEPTED' && c;
      });
      expect(done.submissionAttempts).toBe(3);
      expect(t.clearinghouse.submissionsByKey.get(claim.id)).toBe(1);
    });

    it('records a 277CA rejection', async () => {
      const refs = await createPatientWithPolicy(t, p);
      const { body: claim } = await createClaim(refs, '2026-06-01', 'D9999').expect(201);
      await t.http().post(`/claims/${claim.id}/submit`).set(auth).expect(202);
      const done = await waitFor(async () => {
        const c = await getClaim(claim.id);
        return c.status === 'REJECTED' && c;
      });
      expect(done.rejectionReason).toMatch(/D9999/);
      // REJECTED is terminal.
      await t.http().post(`/claims/${claim.id}/submit`).set(auth).expect(409);
    });

    it('after the last retry the claim stays SUBMITTED and the failure is audited', async () => {
      const refs = await createPatientWithPolicy(t, p);
      const { body: claim } = await createClaim(refs, '2026-06-01').expect(201);
      t.clearinghouse.failNext('submit', 3); // QUEUE_ATTEMPTS=3 in tests
      await t.http().post(`/claims/${claim.id}/submit`).set(auth).expect(202);
      await waitFor(async () => {
        const rows = await t.db.query(`SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'claim.submission_failed'`, [claim.id]);
        return rows.length > 0;
      });
      const c = await getClaim(claim.id);
      expect(c.status).toBe('SUBMITTED');
      expect(c.clearinghouseClaimId).toBeNull();
    });
  });

  describe('eligibility (270/271 via BullMQ)', () => {
    const check = async (policyId: string) => {
      const res = await t.http().post('/eligibility-checks').set(bearer(p.users.FRONT_DESK.token)).send({ policyId }).expect(202);
      expect(res.body.status).toBe('PENDING');
      return waitFor(async () => {
        const c = (await t.http().get(`/eligibility-checks/${res.body.id}`).set(auth).expect(200)).body;
        return c.status !== 'PENDING' && c;
      });
    };

    it('ACTIVE with coverage details', async () => {
      const refs = await createPatientWithPolicy(t, p);
      const result = await check(refs.policyId);
      expect(result.status).toBe('ACTIVE');
      expect(result.response.coverage.preventivePercent).toBe(100);
    });

    it('INACTIVE for a terminated member', async () => {
      const refs = await createPatientWithPolicy(t, p, { memberId: 'INACTIVE42' });
      expect((await check(refs.policyId)).status).toBe('INACTIVE');
    });

    it('ERROR once retries are exhausted', async () => {
      const refs = await createPatientWithPolicy(t, p);
      t.clearinghouse.failNext('eligibility', 3);
      const result = await check(refs.policyId);
      expect(result.status).toBe('ERROR');
      expect(result.attempts).toBe(3);
    });
  });
});
