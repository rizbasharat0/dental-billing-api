import { INestApplication } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import { Queue } from 'bullmq';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { CLEARINGHOUSE } from '../src/clearinghouse/clearinghouse.client';
import { MockClearinghouse } from '../src/clearinghouse/mock-clearinghouse';
import { CLAIM_SUBMISSION_QUEUE, ELIGIBILITY_QUEUE } from '../src/queues/queues';

export const PASSWORD = 'TestPass123!';
let passwordHash: string | undefined;

export interface TestContext {
  app: INestApplication<App>;
  db: DataSource;
  clearinghouse: MockClearinghouse;
  http: () => ReturnType<typeof request>;
  close: () => Promise<void>;
}

export async function createApp(): Promise<TestContext> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  await app.init();
  const db = app.get(DataSource);
  await resetDatabase(db);
  return {
    app,
    db,
    clearinghouse: app.get<MockClearinghouse>(CLEARINGHOUSE),
    http: () => request(app.getHttpServer()),
    close: async () => {
      for (const name of [ELIGIBILITY_QUEUE, CLAIM_SUBMISSION_QUEUE]) {
        await app.get<Queue>(getQueueToken(name)).obliterate({ force: true });
      }
      await app.close();
    },
  };
}

export async function resetDatabase(db: DataSource) {
  await db.query(`TRUNCATE practices, users, patients, insurance_policies, eligibility_checks,
                  claims, claim_lines, payments, payment_allocations, audit_log CASCADE`);
}

export interface PracticeFixture {
  id: string;
  users: Record<'ADMIN' | 'BILLER' | 'FRONT_DESK', { id: string; email: string; token: string }>;
}

/** A practice with one user per role, all logged in through the real /auth/login. */
export async function createPractice(t: TestContext, slug: string, timezone = 'America/New_York'): Promise<PracticeFixture> {
  passwordHash ??= await bcrypt.hash(PASSWORD, 4);
  const [{ id }] = await t.db.query(
    `INSERT INTO practices (name, npi, timezone) VALUES ($1, '1234567893', $2) RETURNING id`,
    [`Practice ${slug}`, timezone],
  );
  const users = {} as PracticeFixture['users'];
  for (const role of ['ADMIN', 'BILLER', 'FRONT_DESK'] as const) {
    const email = `${role.toLowerCase()}@${slug}.test`;
    const [{ id: userId }] = await t.db.query(
      `INSERT INTO users (practice_id, email, password_hash, full_name, role) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [id, email, passwordHash, `${role} ${slug}`, role],
    );
    const res = await t.http().post('/auth/login').send({ email, password: PASSWORD }).expect(200);
    users[role] = { id: userId, email, token: res.body.accessToken };
  }
  return { id, users };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function createPatientWithPolicy(
  t: TestContext,
  practice: PracticeFixture,
  policy: { memberId?: string; effectiveFrom?: string; effectiveTo?: string } = {},
) {
  const auth = bearer(practice.users.BILLER.token);
  const patient = await t
    .http()
    .post('/patients')
    .set(auth)
    .send({ firstName: 'Test', lastName: 'Patient', dateOfBirth: '1990-05-01' })
    .expect(201);
  const pol = await t
    .http()
    .post(`/patients/${patient.body.id}/policies`)
    .set(auth)
    .send({
      payerId: 'DEMO1',
      payerName: 'Test Payer',
      memberId: policy.memberId ?? 'M12345',
      effectiveFrom: policy.effectiveFrom ?? '2025-01-01',
      ...(policy.effectiveTo ? { effectiveTo: policy.effectiveTo } : {}),
    })
    .expect(201);
  return { patientId: patient.body.id as string, policyId: pol.body.id as string };
}

/**
 * Inserts a claim directly in a given status, for tests that need a claim
 * "already accepted" without running the submission pipeline.
 */
export async function insertClaim(
  t: TestContext,
  practiceId: string,
  refs: { patientId: string; policyId: string; createdBy: string },
  opts: { status: string; dateOfService: string; lineCharges: number[]; paidCents?: number },
) {
  const total = opts.lineCharges.reduce((a, b) => a + b, 0);
  const [{ id }] = await t.db.query(
    `INSERT INTO claims (practice_id, patient_id, policy_id, status, date_of_service, total_charge_cents, paid_cents, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [practiceId, refs.patientId, refs.policyId, opts.status, opts.dateOfService, total, opts.paidCents ?? 0, refs.createdBy],
  );
  const lineIds: string[] = [];
  for (const [i, charge] of opts.lineCharges.entries()) {
    const [{ id: lineId }] = await t.db.query(
      `INSERT INTO claim_lines (practice_id, claim_id, line_number, cdt_code, charge_cents) VALUES ($1, $2, $3, 'D1110', $4) RETURNING id`,
      [practiceId, id, i + 1, charge],
    );
    lineIds.push(lineId);
  }
  return { claimId: id as string, lineIds };
}

/** Polls until fn returns a truthy value, for results produced by BullMQ workers. */
export async function waitFor<T>(fn: () => Promise<T | undefined | null | false>, timeoutMs = 10_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** Date arithmetic on YYYY-MM-DD strings, in UTC so it never shifts by a day. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
