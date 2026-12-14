#!/usr/bin/env sh
# Prints EXPLAIN (ANALYZE, BUFFERS) for the A/R aging query without and with
# claims_ar_aging_idx. Usage: DATABASE_URL=... scripts/explain-ar-aging.sh
set -eu
PRACTICE=$(psql "$DATABASE_URL" -Atc "SELECT id FROM practices ORDER BY name LIMIT 1")
QUERY=$(node -e "process.stdout.write(require('./dist/reports/ar-aging.sql').AR_AGING_SQL)")

run() {
  psql "$DATABASE_URL" -q <<SQL
PREPARE aging(uuid, date) AS $QUERY;
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF) EXECUTE aging('$PRACTICE', '2026-12-01');
SQL
}

echo "== BEFORE (index dropped) =="
psql "$DATABASE_URL" -qc "DROP INDEX IF EXISTS claims_ar_aging_idx"
run; run >/dev/null; run   # third run is shown warm

echo "== AFTER (index created) =="
psql "$DATABASE_URL" -qc "CREATE INDEX claims_ar_aging_idx ON claims (practice_id, date_of_service)
  INCLUDE (policy_id, total_charge_cents, paid_cents)
  WHERE status IN ('SUBMITTED', 'ACCEPTED', 'PARTIALLY_PAID')" -c "VACUUM ANALYZE claims"
run; run >/dev/null; run
