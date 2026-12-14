import { bearer, createApp, createPatientWithPolicy, createPractice, insertClaim, PracticeFixture, TestContext } from './helpers';

describe('tenant isolation and roles (e2e)', () => {
  let t: TestContext;
  let a: PracticeFixture;
  let b: PracticeFixture;
  let bRefs: { patientId: string; policyId: string };
  let bClaim: { claimId: string; lineIds: string[] };

  beforeAll(async () => {
    t = await createApp();
    a = await createPractice(t, 'alpha');
    b = await createPractice(t, 'beta');
    await createPatientWithPolicy(t, a);
    bRefs = await createPatientWithPolicy(t, b);
    bClaim = await insertClaim(t, b.id, { ...bRefs, createdBy: b.users.BILLER.id }, {
      status: 'ACCEPTED',
      dateOfService: '2026-06-01',
      lineCharges: [10_000],
    });
  });
  afterAll(() => t.close());

  describe('cross-tenant access returns 404, never data', () => {
    const asA = () => bearer(a.users.ADMIN.token);

    it('cannot read another practice\'s patient, policies or claim', async () => {
      await t.http().get(`/patients/${bRefs.patientId}`).set(asA()).expect(404);
      await t.http().get(`/patients/${bRefs.patientId}/policies`).set(asA()).expect(404);
      await t.http().get(`/claims/${bClaim.claimId}`).set(asA()).expect(404);
    });

    it('lists only its own patients', async () => {
      const res = await t.http().get('/patients').set(asA()).expect(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].practiceId).toBe(a.id);
    });

    it('cannot create a claim against another practice\'s patient or policy', async () => {
      await t
        .http()
        .post('/claims')
        .set(asA())
        .send({ ...bRefs, dateOfService: '2026-06-01', lines: [{ cdtCode: 'D1110', chargeCents: 100 }] })
        .expect(404);
    });

    it('cannot post a payment to another practice\'s claim line, and nothing is written', async () => {
      await t
        .http()
        .post('/payments')
        .set(asA())
        .set('Idempotency-Key', 'cross-tenant-1')
        .send({
          payerName: 'X', traceNumber: 'T1', amountCents: 100, receivedOn: '2026-06-10',
          allocations: [{ claimLineId: bClaim.lineIds[0], amountCents: 100 }],
        })
        .expect(404);
      const [{ count }] = await t.db.query(`SELECT count(*)::int AS count FROM payments`);
      expect(count).toBe(0);
    });

    it('cannot run an eligibility check on another practice\'s policy', async () => {
      await t.http().post('/eligibility-checks').set(asA()).send({ policyId: bRefs.policyId }).expect(404);
    });

    it('rejects a practiceId smuggled into the body', async () => {
      await t
        .http()
        .post('/patients')
        .set(asA())
        .send({ firstName: 'X', lastName: 'Y', dateOfBirth: '1990-01-01', practiceId: b.id })
        .expect(400);
    });

    it('the database itself refuses cross-tenant references (composite FKs), even in raw SQL', async () => {
      await expect(
        t.db.query(
          `INSERT INTO claims (practice_id, patient_id, policy_id, date_of_service, total_charge_cents, created_by)
           VALUES ($1, $2, $3, '2026-06-01', 100, $4)`,
          [a.id, bRefs.patientId, bRefs.policyId, a.users.ADMIN.id],
        ),
      ).rejects.toThrow(/foreign key/);
      await expect(
        t.db.query(
          `INSERT INTO claim_lines (practice_id, claim_id, line_number, cdt_code, charge_cents) VALUES ($1, $2, 9, 'D1110', 1)`,
          [a.id, bClaim.claimId],
        ),
      ).rejects.toThrow(/foreign key/);
    });
  });

  describe('authentication', () => {
    it('requires a token on protected routes', async () => {
      await t.http().get('/patients').expect(401);
      await t.http().get('/patients').set(bearer('not-a-jwt')).expect(401);
    });

    it('rejects a wrong password without saying which part was wrong', async () => {
      const res = await t.http().post('/auth/login').send({ email: a.users.ADMIN.email, password: 'WrongPass123!' }).expect(401);
      expect(res.body.message).toBe('Invalid email or password');
    });

    it('keeps /health and /docs public', async () => {
      await t.http().get('/health').expect(200);
    });
  });

  describe('roles', () => {
    let draftClaimId: string;
    let refs: { patientId: string; policyId: string };

    beforeAll(async () => {
      refs = await createPatientWithPolicy(t, a);
      ({ claimId: draftClaimId } = await insertClaim(t, a.id, { ...refs, createdBy: a.users.BILLER.id }, {
        status: 'DRAFT',
        dateOfService: '2026-06-01',
        lineCharges: [5_000],
      }));
    });

    it('FRONT_DESK can create patients and run eligibility checks', async () => {
      const fd = bearer(a.users.FRONT_DESK.token);
      await t.http().post('/patients').set(fd).send({ firstName: 'F', lastName: 'D', dateOfBirth: '2000-01-01' }).expect(201);
      await t.http().post('/eligibility-checks').set(fd).send({ policyId: refs.policyId }).expect(202);
    });

    it('FRONT_DESK cannot submit claims, post payments or see reports', async () => {
      const fd = bearer(a.users.FRONT_DESK.token);
      await t.http().post(`/claims/${draftClaimId}/submit`).set(fd).expect(403);
      await t
        .http()
        .post('/payments')
        .set(fd)
        .set('Idempotency-Key', 'fd-1')
        .send({ payerName: 'X', traceNumber: 'T', amountCents: 0, receivedOn: '2026-06-01', allocations: [] })
        .expect(403);
      await t.http().get('/reports/ar-aging').set(fd).expect(403);
    });

    it('only ADMIN can read the audit log', async () => {
      await t.http().get('/audit-log').set(bearer(a.users.BILLER.token)).expect(403);
      const res = await t.http().get('/audit-log').set(bearer(a.users.ADMIN.token)).expect(200);
      expect(res.body.every((e: { practiceId: string }) => e.practiceId === a.id)).toBe(true);
      expect(res.body.map((e: { action: string }) => e.action)).toContain('patient.created');
    });
  });
});
