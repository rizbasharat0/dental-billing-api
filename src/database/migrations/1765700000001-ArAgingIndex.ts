import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Partial covering index for GET /reports/ar-aging.
 *
 * - practice_id first: every query is tenant-scoped, so it is the equality key.
 * - date_of_service second: the report filters and buckets on it.
 * - INCLUDE the columns the report reads, so Postgres can answer from the index
 *   alone (index-only scan) without visiting the table heap.
 * - WHERE status IN (open statuses): paid, denied, rejected and draft claims are
 *   never in A/R, so they are left out and the index stays small.
 *
 * See docs/QUERY_PLANS.md for EXPLAIN (ANALYZE, BUFFERS) before and after.
 */
export class ArAgingIndex1765700000001 implements MigrationInterface {
  name = 'ArAgingIndex1765700000001';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE INDEX claims_ar_aging_idx
        ON claims (practice_id, date_of_service)
        INCLUDE (policy_id, total_charge_cents, paid_cents)
        WHERE status IN ('SUBMITTED', 'ACCEPTED', 'PARTIALLY_PAID')`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS claims_ar_aging_idx`);
  }
}
