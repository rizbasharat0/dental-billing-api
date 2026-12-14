import { bearer, createApp, createPatientWithPolicy, createPractice, insertClaim, PracticeFixture, TestContext } from './helpers';

describe('POST /payments (e2e)', () => {
  let t: TestContext;
  let p: PracticeFixture;
  let auth: { Authorization: string };
  let refs: { patientId: string; policyId: string };

  beforeAll(async () => {
    t = await createApp();
    p = await createPractice(t, 'pay');
    auth = bearer(p.users.BILLER.token);
    refs = await createPatientWithPolicy(t, p);
  });
  afterAll(() => t.close());

  const accepted = (lineCharges: number[], status = 'ACCEPTED', paidCents = 0) =>
    insertClaim(t, p.id, { ...refs, createdBy: p.users.BILLER.id }, { status, dateOfService: '2026-06-01', lineCharges, paidCents });

  const body = (allocations: { claimLineId: string; amountCents: number }[], extra: object = {}) => ({
    payerName: 'Test Payer',
    traceNumber: 'ERA-1',
    receivedOn: '2026-06-20',
    amountCents: allocations.reduce((s, a) => s + a.amountCents, 0),
    allocations,
    ...extra,
  });

  const post = (key: string | null, payload: object) => {
    const req = t.http().post('/payments').set(auth);
    return key ? req.set('Idempotency-Key', key).send(payload) : req.send(payload);
  };

  const claimRow = async (id: string) =>
    (await t.db.query(`SELECT status, paid_cents FROM claims WHERE id = $1`, [id]))[0] as { status: string; paid_cents: number };

  it('allocates across lines, updates balances and status, and writes the audit log', async () => {
    const { claimId, lineIds } = await accepted([10_000, 20_000]);
    const res = await post('pay-1', body([{ claimLineId: lineIds[0], amountCents: 10_000 }, { claimLineId: lineIds[1], amountCents: 5_000 }])).expect(201);
    expect(res.headers['idempotent-replayed']).toBe('false');
    expect(res.body.allocations).toHaveLength(2);
    expect(await claimRow(claimId)).toEqual({ status: 'PARTIALLY_PAID', paid_cents: 15_000 });

    await post('pay-2', body([{ claimLineId: lineIds[1], amountCents: 15_000 }])).expect(201);
    expect(await claimRow(claimId)).toEqual({ status: 'PAID', paid_cents: 30_000 });

    const audit = await t.db.query(`SELECT action, details FROM audit_log WHERE entity_id = $1 ORDER BY id`, [claimId]);
    expect(audit.map((a: { details: { to: string } }) => a.details.to)).toEqual(['PARTIALLY_PAID', 'PAID']);
  });

  it('requires an Idempotency-Key header', async () => {
    const { lineIds } = await accepted([1_000]);
    await post(null, body([{ claimLineId: lineIds[0], amountCents: 1_000 }])).expect(400);
  });

  it('replays the original result for the same key and body', async () => {
    const { claimId, lineIds } = await accepted([1_000]);
    const payload = body([{ claimLineId: lineIds[0], amountCents: 400 }]);
    const first = await post('replay-1', payload).expect(201);
    const second = await post('replay-1', payload).expect(201);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body).toEqual(first.body);
    expect((await claimRow(claimId)).paid_cents).toBe(400); // posted once, not twice
  });

  it('rejects the same key with a different body', async () => {
    const { lineIds } = await accepted([1_000]);
    await post('reuse-1', body([{ claimLineId: lineIds[0], amountCents: 100 }])).expect(201);
    const res = await post('reuse-1', body([{ claimLineId: lineIds[0], amountCents: 200 }])).expect(422);
    expect(res.body.message).toMatch(/different request body/);
  });

  it('rejects over-allocation and rolls everything back, including the key', async () => {
    const { claimId, lineIds } = await accepted([1_000, 1_000]);
    await post('over-1', body([{ claimLineId: lineIds[0], amountCents: 500 }, { claimLineId: lineIds[1], amountCents: 1_001 }])).expect(422);
    expect(await claimRow(claimId)).toEqual({ status: 'ACCEPTED', paid_cents: 0 });
    const lines = await t.db.query(`SELECT paid_cents FROM claim_lines WHERE claim_id = $1`, [claimId]);
    expect(lines.every((l: { paid_cents: number }) => l.paid_cents === 0)).toBe(true);
    // The failed attempt did not consume the key: a corrected request can use it.
    await post('over-1', body([{ claimLineId: lineIds[0], amountCents: 500 }])).expect(201);
  });

  it('rejects an ERA whose total does not match its allocations', async () => {
    const { lineIds } = await accepted([1_000]);
    await post('unbalanced-1', body([{ claimLineId: lineIds[0], amountCents: 100 }], { amountCents: 101 })).expect(422);
  });

  it('returns 409 when posting to a claim that is not payable', async () => {
    for (const status of ['DRAFT', 'SUBMITTED', 'REJECTED', 'DENIED']) {
      const { lineIds } = await accepted([1_000], status);
      await post(`not-payable-${status}`, body([{ claimLineId: lineIds[0], amountCents: 100 }])).expect(409);
    }
  });

  it('denies a claim with a zero-dollar ERA', async () => {
    const { claimId } = await accepted([1_000]);
    await post('deny-1', body([], { deniedClaimIds: [claimId] })).expect(201);
    expect((await claimRow(claimId)).status).toBe('DENIED');
  });

  describe('concurrency', () => {
    it('two different payments racing for the same line: exactly one wins', async () => {
      const { claimId, lineIds } = await accepted([10_000]);
      const results = await Promise.all(
        ['race-a', 'race-b'].map((key) => post(key, body([{ claimLineId: lineIds[0], amountCents: 7_000 }]))),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
      expect((await claimRow(claimId)).paid_cents).toBe(7_000);
    });

    it('many payments racing on one claim never exceed the charge', async () => {
      const { claimId, lineIds } = await accepted([10_000]);
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) => post(`swarm-${i}`, body([{ claimLineId: lineIds[0], amountCents: 3_000 }]))),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(3);
      expect((await claimRow(claimId)).paid_cents).toBe(9_000);
    });

    it('the same key sent concurrently creates one payment', async () => {
      const { claimId, lineIds } = await accepted([10_000]);
      const payload = body([{ claimLineId: lineIds[0], amountCents: 2_500 }]);
      const results = await Promise.all(Array.from({ length: 5 }, () => post('same-key-race', payload)));
      expect(results.every((r) => r.status === 201)).toBe(true);
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect((await claimRow(claimId)).paid_cents).toBe(2_500);
    });
  });
});
