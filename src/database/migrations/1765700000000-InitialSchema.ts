import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Initial schema.
 *
 * Tenancy rule: every tenant-owned table has practice_id, and every reference
 * between tenant-owned tables is a COMPOSITE foreign key (practice_id, x_id)
 * pointing at a UNIQUE (practice_id, id) on the parent. A row in practice A
 * therefore cannot reference a row in practice B, even with hand-written SQL.
 *
 * Money is stored as integer cents with CHECK constraints, never floats.
 */
export class InitialSchema1765700000000 implements MigrationInterface {
  name = 'InitialSchema1765700000000';

  public async up(q: QueryRunner): Promise<void> {
    // gen_random_uuid() is built into Postgres 13+, so no extension is needed.

    await q.query(`CREATE TYPE user_role AS ENUM ('ADMIN', 'BILLER', 'FRONT_DESK')`);
    await q.query(`CREATE TYPE claim_status AS ENUM
      ('DRAFT', 'SUBMITTED', 'ACCEPTED', 'REJECTED', 'PAID', 'PARTIALLY_PAID', 'DENIED')`);
    await q.query(`CREATE TYPE eligibility_status AS ENUM ('PENDING', 'ACTIVE', 'INACTIVE', 'ERROR')`);

    await q.query(`
      CREATE TABLE practices (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name        text NOT NULL,
        npi         char(10) NOT NULL CHECK (npi ~ '^[0-9]{10}$'),
        timezone    text NOT NULL DEFAULT 'America/New_York',
        created_at  timestamptz NOT NULL DEFAULT now()
      )`);

    await q.query(`
      CREATE TABLE users (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        practice_id    uuid NOT NULL REFERENCES practices (id),
        email          text NOT NULL,
        password_hash  text NOT NULL,
        full_name      text NOT NULL,
        role           user_role NOT NULL,
        created_at     timestamptz NOT NULL DEFAULT now(),
        UNIQUE (practice_id, id)
      )`);
    // Login is by email, so emails are unique across the whole system (case-insensitive).
    await q.query(`CREATE UNIQUE INDEX users_email_uq ON users (lower(email))`);

    await q.query(`
      CREATE TABLE patients (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        practice_id    uuid NOT NULL REFERENCES practices (id),
        first_name     text NOT NULL,
        last_name      text NOT NULL,
        date_of_birth  date NOT NULL,
        created_at     timestamptz NOT NULL DEFAULT now(),
        UNIQUE (practice_id, id)
      )`);
    await q.query(`CREATE INDEX patients_practice_name_idx ON patients (practice_id, last_name, first_name)`);

    await q.query(`
      CREATE TABLE insurance_policies (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        practice_id     uuid NOT NULL,
        patient_id      uuid NOT NULL,
        payer_id        text NOT NULL,
        payer_name      text NOT NULL,
        member_id       text NOT NULL,
        group_number    text,
        effective_from  date NOT NULL,
        effective_to    date,
        created_at      timestamptz NOT NULL DEFAULT now(),
        UNIQUE (practice_id, id),
        UNIQUE (practice_id, patient_id, id),
        FOREIGN KEY (practice_id, patient_id) REFERENCES patients (practice_id, id),
        CHECK (effective_to IS NULL OR effective_to >= effective_from)
      )`);

    await q.query(`
      CREATE TABLE eligibility_checks (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        practice_id   uuid NOT NULL,
        policy_id     uuid NOT NULL,
        service_date  date NOT NULL,
        status        eligibility_status NOT NULL DEFAULT 'PENDING',
        response      jsonb,
        error         text,
        attempts      integer NOT NULL DEFAULT 0,
        requested_by  uuid NOT NULL,
        created_at    timestamptz NOT NULL DEFAULT now(),
        completed_at  timestamptz,
        UNIQUE (practice_id, id),
        FOREIGN KEY (practice_id, policy_id) REFERENCES insurance_policies (practice_id, id),
        FOREIGN KEY (practice_id, requested_by) REFERENCES users (practice_id, id)
      )`);

    await q.query(`
      CREATE TABLE claims (
        id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        practice_id               uuid NOT NULL,
        patient_id                uuid NOT NULL,
        policy_id                 uuid NOT NULL,
        status                    claim_status NOT NULL DEFAULT 'DRAFT',
        date_of_service           date NOT NULL,
        total_charge_cents        integer NOT NULL CHECK (total_charge_cents > 0),
        paid_cents                integer NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
        clearinghouse_claim_id    text,
        rejection_reason          text,
        submission_attempts       integer NOT NULL DEFAULT 0,
        submitted_at              timestamptz,
        created_by                uuid NOT NULL,
        created_at                timestamptz NOT NULL DEFAULT now(),
        updated_at                timestamptz NOT NULL DEFAULT now(),
        UNIQUE (practice_id, id),
        -- The policy must belong to this patient, in this practice.
        FOREIGN KEY (practice_id, patient_id, policy_id)
          REFERENCES insurance_policies (practice_id, patient_id, id),
        FOREIGN KEY (practice_id, created_by) REFERENCES users (practice_id, id),
        CHECK (paid_cents <= total_charge_cents)
      )`);
    await q.query(`CREATE INDEX claims_practice_status_idx ON claims (practice_id, status, created_at DESC)`);

    await q.query(`
      CREATE TABLE claim_lines (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        practice_id   uuid NOT NULL,
        claim_id      uuid NOT NULL,
        line_number   integer NOT NULL CHECK (line_number > 0),
        cdt_code      char(5) NOT NULL CHECK (cdt_code ~ '^D[0-9]{4}$'),
        tooth_number  text,
        surface       text,
        charge_cents  integer NOT NULL CHECK (charge_cents > 0),
        paid_cents    integer NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
        UNIQUE (practice_id, id),
        UNIQUE (claim_id, line_number),
        FOREIGN KEY (practice_id, claim_id) REFERENCES claims (practice_id, id),
        CHECK (paid_cents <= charge_cents)
      )`);

    await q.query(`
      CREATE TABLE payments (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        practice_id      uuid NOT NULL REFERENCES practices (id),
        idempotency_key  text NOT NULL,
        request_hash     char(64) NOT NULL,
        payer_name       text NOT NULL,
        trace_number     text NOT NULL,
        amount_cents     integer NOT NULL CHECK (amount_cents >= 0),
        received_on      date NOT NULL,
        created_by       uuid NOT NULL,
        created_at       timestamptz NOT NULL DEFAULT now(),
        UNIQUE (practice_id, id),
        UNIQUE (practice_id, idempotency_key),
        FOREIGN KEY (practice_id, created_by) REFERENCES users (practice_id, id)
      )`);

    await q.query(`
      CREATE TABLE payment_allocations (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        practice_id    uuid NOT NULL,
        payment_id     uuid NOT NULL,
        claim_line_id  uuid NOT NULL,
        amount_cents   integer NOT NULL CHECK (amount_cents > 0),
        UNIQUE (payment_id, claim_line_id),
        FOREIGN KEY (practice_id, payment_id) REFERENCES payments (practice_id, id),
        FOREIGN KEY (practice_id, claim_line_id) REFERENCES claim_lines (practice_id, id)
      )`);

    await q.query(`
      CREATE TABLE audit_log (
        id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        practice_id  uuid NOT NULL REFERENCES practices (id),
        user_id      uuid,
        action       text NOT NULL,
        entity_type  text NOT NULL,
        entity_id    uuid NOT NULL,
        details      jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at   timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY (practice_id, user_id) REFERENCES users (practice_id, id)
      )`);
    await q.query(`CREATE INDEX audit_log_practice_created_idx ON audit_log (practice_id, created_at DESC)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const table of [
      'audit_log',
      'payment_allocations',
      'payments',
      'claim_lines',
      'claims',
      'eligibility_checks',
      'insurance_policies',
      'patients',
      'users',
      'practices',
    ]) {
      await q.query(`DROP TABLE IF EXISTS ${table}`);
    }
    await q.query(`DROP TYPE IF EXISTS eligibility_status`);
    await q.query(`DROP TYPE IF EXISTS claim_status`);
    await q.query(`DROP TYPE IF EXISTS user_role`);
  }
}
