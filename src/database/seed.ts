import 'reflect-metadata';
import * as bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';
import { EntityManager } from 'typeorm';
import { createStandaloneDataSource } from './data-source';

/**
 * Demo data: 2 practices, one user per role in each, patients, policies and
 * claims spread across every status and every aging bucket.
 *
 * Idempotent: if the demo admin already exists, nothing is written. Safe to
 * run on every deploy. All names, IDs and payers are fictional.
 */
export const DEMO_PASSWORD = 'DemoPass123!';

interface PracticeSeed {
  name: string;
  npi: string;
  timezone: string;
  domain: string;
}

const PRACTICES: PracticeSeed[] = [
  { name: 'Bright Smile Dental (demo)', npi: '1234567893', timezone: 'America/New_York', domain: 'brightsmile.demo' },
  { name: 'Lakeside Family Dentistry (demo)', npi: '1987654323', timezone: 'America/Chicago', domain: 'lakeside.demo' },
];

const PAYERS = [
  { payerId: 'DEMO1', payerName: 'Summit Dental Insurance (demo)' },
  { payerId: 'DEMO2', payerName: 'Harbor Mutual Dental (demo)' },
  { payerId: 'DEMO3', payerName: 'Pinecrest Benefits (demo)' },
];

const PATIENTS = [
  ['Maria', 'Lopez', '1988-04-12'],
  ['James', 'Carter', '1975-09-30'],
  ['Aisha', 'Khan', '1992-01-18'],
  ['Daniel', 'Nguyen', '2001-06-05'],
  ['Emily', 'Brooks', '1969-11-22'],
  ['Omar', 'Haddad', '1983-03-09'],
];

/** [days before today, status, lines(cdt, charge cents), paid fraction] */
const CLAIMS: [number, string, [string, number][], number][] = [
  [3, 'DRAFT', [['D0120', 6500], ['D1110', 11000]], 0],
  [12, 'SUBMITTED', [['D0150', 9500], ['D0210', 15000]], 0],
  [25, 'ACCEPTED', [['D1110', 11000], ['D0274', 7000]], 0],
  [45, 'ACCEPTED', [['D2391', 21000]], 0],
  [55, 'PARTIALLY_PAID', [['D2740', 125000], ['D0220', 3500]], 0.5],
  [75, 'ACCEPTED', [['D4341', 28000], ['D4342', 19000]], 0],
  [88, 'PARTIALLY_PAID', [['D3330', 115000]], 0.4],
  [120, 'ACCEPTED', [['D7140', 18000]], 0],
  [160, 'ACCEPTED', [['D2750', 130000]], 0],
  [30, 'PAID', [['D0120', 6500], ['D1110', 11000]], 1],
  [40, 'REJECTED', [['D9999', 5000]], 0],
];

async function seedPractice(m: EntityManager, p: PracticeSeed, passwordHash: string, practiceIndex: number) {
  const [{ id: practiceId }] = await m.query(
    `INSERT INTO practices (name, npi, timezone) VALUES ($1, $2, $3) RETURNING id`,
    [p.name, p.npi, p.timezone],
  );

  const userIds: Record<string, string> = {};
  for (const [role, local, fullName] of [
    ['ADMIN', 'admin', 'Demo Admin'],
    ['BILLER', 'biller', 'Demo Biller'],
    ['FRONT_DESK', 'frontdesk', 'Demo Front Desk'],
  ]) {
    const [{ id }] = await m.query(
      `INSERT INTO users (practice_id, email, password_hash, full_name, role) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [practiceId, `${local}@${p.domain}`, passwordHash, fullName, role],
    );
    userIds[role] = id;
  }

  const [{ today }] = await m.query(`SELECT (now() AT TIME ZONE $1)::date::text AS today`, [p.timezone]);

  const policies: { patientId: string; policyId: string; payerName: string; memberId: string }[] = [];
  for (const [i, [first, last, dob]] of PATIENTS.entries()) {
    const [{ id: patientId }] = await m.query(
      `INSERT INTO patients (practice_id, first_name, last_name, date_of_birth) VALUES ($1, $2, $3, $4) RETURNING id`,
      [practiceId, first, last, dob],
    );
    const payer = PAYERS[(i + practiceIndex) % PAYERS.length];
    // Patient 5 demonstrates the mock's "INACTIVE" member ID rule, patient 6 the "DENY" rule.
    const memberId = i === 4 ? `INACTIVE${1000 + i}` : i === 5 ? `DENY${1000 + i}` : `M${practiceIndex}${100000 + i}`;
    const [{ id: policyId }] = await m.query(
      `INSERT INTO insurance_policies (practice_id, patient_id, payer_id, payer_name, member_id, group_number, effective_from)
       VALUES ($1, $2, $3, $4, $5, $6, '2025-01-01') RETURNING id`,
      [practiceId, patientId, payer.payerId, payer.payerName, memberId, `GRP-${100 + i}`],
    );
    policies.push({ patientId, policyId, payerName: payer.payerName, memberId });
  }

  let paymentNo = 0;
  for (const [i, [daysAgo, status, lines, paidFraction]] of CLAIMS.entries()) {
    // Avoid the INACTIVE/DENY patients for claims that the mock would not accept.
    const policy = policies[i % 4];
    const total = lines.reduce((s, [, c]) => s + c, 0);
    const submitted = status !== 'DRAFT';
    const [{ id: claimId }] = await m.query(
      `INSERT INTO claims (practice_id, patient_id, policy_id, status, date_of_service, total_charge_cents,
                           clearinghouse_claim_id, rejection_reason, submission_attempts, submitted_at, created_by)
       VALUES ($1, $2, $3, $4, $5::date - $6::int, $7, NULL, $8, $9,
               CASE WHEN $10 THEN now() - make_interval(days => $6::int - 1) END, $11)
       RETURNING id`,
      [
        practiceId,
        policy.patientId,
        policy.policyId,
        submitted ? 'SUBMITTED' : 'DRAFT', // final status set below, once lines and payments exist
        today,
        daysAgo,
        total,
        status === 'REJECTED' ? 'Invalid procedure code D9999' : null,
        submitted ? 1 : 0,
        submitted,
        userIds.BILLER,
      ],
    );
    if (submitted) {
      // Same ID the mock clearinghouse derives from the submission key (claim id).
      const chId = `CH-${createHash('sha256').update(claimId).digest('hex').slice(0, 16).toUpperCase()}`;
      await m.query(`UPDATE claims SET clearinghouse_claim_id = $2 WHERE id = $1`, [claimId, chId]);
    }

    const lineRows: { id: string; charge: number }[] = [];
    for (const [n, [cdt, charge]] of lines.entries()) {
      const [{ id }] = await m.query(
        `INSERT INTO claim_lines (practice_id, claim_id, line_number, cdt_code, charge_cents)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [practiceId, claimId, n + 1, cdt, charge],
      );
      lineRows.push({ id, charge });
    }

    let paid = 0;
    if (paidFraction > 0) {
      paymentNo += 1;
      const allocations = lineRows.map((l) => ({ id: l.id, amount: Math.floor(l.charge * paidFraction) }));
      paid = allocations.reduce((s, a) => s + a.amount, 0);
      const [{ id: paymentId }] = await m.query(
        `INSERT INTO payments (practice_id, idempotency_key, request_hash, payer_name, trace_number, amount_cents, received_on, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date - $8::int, $9) RETURNING id`,
        [
          practiceId,
          `seed-${paymentNo}`,
          '0'.repeat(64),
          policy.payerName,
          `ERA-SEED-${practiceIndex}${paymentNo}`,
          paid,
          today,
          Math.max(daysAgo - 20, 0),
          userIds.BILLER,
        ],
      );
      for (const a of allocations) {
        await m.query(
          `INSERT INTO payment_allocations (practice_id, payment_id, claim_line_id, amount_cents) VALUES ($1, $2, $3, $4)`,
          [practiceId, paymentId, a.id, a.amount],
        );
        await m.query(`UPDATE claim_lines SET paid_cents = $2 WHERE id = $1`, [a.id, a.amount]);
      }
    }
    await m.query(`UPDATE claims SET status = $2, paid_cents = $3 WHERE id = $1`, [claimId, status, paid]);
  }
  return practiceId;
}

async function main() {
  const ds = await createStandaloneDataSource().initialize();
  try {
    const existing = await ds.query(`SELECT 1 FROM users WHERE lower(email) = 'admin@brightsmile.demo'`);
    if (existing.length > 0) {
      console.log('Demo data already present, skipping seed');
      return;
    }
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    await ds.transaction(async (m) => {
      for (const [i, p] of PRACTICES.entries()) await seedPractice(m, p, passwordHash, i);
    });
    console.log(`Seeded ${PRACTICES.length} demo practices. Password for all demo users: ${DEMO_PASSWORD}`);
  } finally {
    await ds.destroy();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Seed failed', err);
    process.exit(1);
  });
}
