-- Synthetic data for docs/QUERY_PLANS.md. Run against an EMPTY, migrated database:
--   psql "$DATABASE_URL" -f scripts/perf-data.sql
-- 20 practices x 200 patients x 125 claims = 500,000 claims, about 35% of them open A/R.
BEGIN;

INSERT INTO practices (name, npi, timezone)
SELECT 'Perf Practice ' || g, '1234567893', 'America/New_York' FROM generate_series(1, 20) g;

INSERT INTO users (practice_id, email, password_hash, full_name, role)
SELECT id, 'perf-' || id || '@perf.test', 'x', 'Perf Biller', 'BILLER' FROM practices;

INSERT INTO patients (practice_id, first_name, last_name, date_of_birth)
SELECT p.id, 'First' || g, 'Last' || g, date '1960-01-01' + (g * 37) % 15000
  FROM practices p, generate_series(1, 200) g;

INSERT INTO insurance_policies (practice_id, patient_id, payer_id, payer_name, member_id, effective_from)
SELECT pt.practice_id, pt.id, 'P' || (abs(hashtext(pt.id::text)) % 5),
       'Payer ' || (abs(hashtext(pt.id::text)) % 5), 'M' || left(pt.id::text, 8), date '2020-01-01'
  FROM patients pt;

INSERT INTO claims (practice_id, patient_id, policy_id, status, date_of_service,
                    total_charge_cents, paid_cents, created_by)
SELECT ip.practice_id, ip.patient_id, ip.id,
       s.status::claim_status,
       date '2026-12-01' - ((g * 7919) % 730),
       20000,
       CASE WHEN s.status = 'PAID' THEN 20000 WHEN s.status = 'PARTIALLY_PAID' THEN 8000 ELSE 0 END,
       u.id
  FROM insurance_policies ip
  JOIN users u ON u.practice_id = ip.practice_id
  CROSS JOIN generate_series(1, 125) g
  CROSS JOIN LATERAL (
    SELECT (ARRAY['PAID','PAID','PAID','PAID','DENIED','REJECTED','DRAFT',
                  'SUBMITTED','ACCEPTED','ACCEPTED','PARTIALLY_PAID'])[1 + (g * 31 + abs(hashtext(ip.id::text))) % 11] AS status
  ) s;

COMMIT;
VACUUM ANALYZE;
