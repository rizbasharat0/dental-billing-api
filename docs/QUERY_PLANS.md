# A/R aging query plans

`GET /reports/ar-aging` runs the query in [`src/reports/ar-aging.sql.ts`](../src/reports/ar-aging.sql.ts).
This page shows real `EXPLAIN (ANALYZE, BUFFERS)` output for it, without and with the
partial covering index added in migration `1765700000001-ArAgingIndex`.

## Setup

- PostgreSQL 16.15, local machine, default settings, warm cache (the plans below are from a repeat run).
- Data from [`scripts/perf-data.sql`](../scripts/perf-data.sql): 20 practices, 4,000 patients,
  **500,000 claims**. About 36% are open A/R (SUBMITTED, ACCEPTED, PARTIALLY_PAID); the rest are
  PAID, DENIED, REJECTED or DRAFT.
- One practice's report as of 2026-12-01: 9,087 open claims across 5 payers.
- Reproduce with `scripts/explain-ar-aging.sh` (it drops the index, explains, recreates it, explains again).

## The index

```sql
CREATE INDEX claims_ar_aging_idx
  ON claims (practice_id, date_of_service)
  INCLUDE (policy_id, total_charge_cents, paid_cents)
  WHERE status IN ('SUBMITTED', 'ACCEPTED', 'PARTIALLY_PAID');
```

- `practice_id` first: every query is tenant-scoped, so it is the equality column.
- `date_of_service` second: the range filter (`<= as_of`) and the value the buckets are computed from.
- `INCLUDE (...)`: the other columns the query reads, so Postgres never visits the table.
- `WHERE status IN (...)`: closed claims (about 64% of rows here) are never in A/R, so they are not in the index at all.

## Before: without `claims_ar_aging_idx`

The planner uses the general-purpose `claims_practice_status_idx (practice_id, status, created_at)`
to find the open claims, then has to fetch every matching row from the table (Bitmap Heap Scan,
6,600 heap blocks) to read `date_of_service`, `policy_id` and the money columns.

```
 Sort (actual time=28.691..28.696 rows=5 loops=1)
   Sort Key: (sum((c.total_charge_cents - c.paid_cents))) DESC, ip.payer_name
   Sort Method: quicksort  Memory: 25kB
   Buffers: shared hit=6685
   ->  GroupAggregate (actual time=25.054..28.656 rows=5 loops=1)
         Group Key: ip.payer_name
         Buffers: shared hit=6679
         ->  Sort (actual time=24.293..25.069 rows=9087 loops=1)
               Sort Key: ip.payer_name
               Sort Method: quicksort  Memory: 810kB
               Buffers: shared hit=6679
               ->  Hash Join (actual time=2.623..21.447 rows=9087 loops=1)
                     Hash Cond: (c.policy_id = ip.id)
                     Buffers: shared hit=6679
                     ->  Bitmap Heap Scan on claims c (actual time=2.125..18.212 rows=9087 loops=1)
                           Recheck Cond: ((practice_id = '81e0cf09-e0a9-43dd-b7da-76b723f4d68d'::uuid) AND (status = ANY ('{SUBMITTED,ACCEPTED,PARTIALLY_PAID}'::claim_status[])))
                           Filter: (date_of_service <= '2026-12-01'::date)
                           Heap Blocks: exact=6600
                           Buffers: shared hit=6614
                           ->  Bitmap Index Scan on claims_practice_status_idx (actual time=1.100..1.100 rows=9087 loops=1)
                                 Index Cond: ((practice_id = '81e0cf09-e0a9-43dd-b7da-76b723f4d68d'::uuid) AND (status = ANY ('{SUBMITTED,ACCEPTED,PARTIALLY_PAID}'::claim_status[])))
                                 Buffers: shared hit=14
                     ->  Hash (actual time=0.476..0.478 rows=200 loops=1)
                           Buckets: 1024  Batches: 1  Memory Usage: 19kB
                           Buffers: shared hit=65
                           ->  Bitmap Heap Scan on insurance_policies ip (actual time=0.050..0.425 rows=200 loops=1)
                                 Recheck Cond: (practice_id = '81e0cf09-e0a9-43dd-b7da-76b723f4d68d'::uuid)
                                 Heap Blocks: exact=62
                                 Buffers: shared hit=65
                                 ->  Bitmap Index Scan on insurance_policies_practice_id_patient_id_id_key (actual time=0.036..0.036 rows=200 loops=1)
                                       Index Cond: (practice_id = '81e0cf09-e0a9-43dd-b7da-76b723f4d68d'::uuid)
                                       Buffers: shared hit=3
 Planning:
   Buffers: shared hit=359
 Planning Time: 1.315 ms
 Execution Time: 28.902 ms
```

## After: with `claims_ar_aging_idx`

An **Index Only Scan** with **Heap Fetches: 0**: every column comes from the index, and the
table itself is not read. The smaller input also lets the planner switch to a HashAggregate.

```
 Sort (actual time=7.446..7.449 rows=5 loops=1)
   Sort Key: (sum((c.total_charge_cents - c.paid_cents))) DESC, ip.payer_name
   Sort Method: quicksort  Memory: 25kB
   Buffers: shared hit=149
   ->  HashAggregate (actual time=7.420..7.423 rows=5 loops=1)
         Group Key: ip.payer_name
         Batches: 1  Memory Usage: 24kB
         Buffers: shared hit=143
         ->  Hash Join (actual time=0.342..3.699 rows=9087 loops=1)
               Hash Cond: (c.policy_id = ip.id)
               Buffers: shared hit=143
               ->  Index Only Scan using claims_ar_aging_idx on claims c (actual time=0.032..1.576 rows=9087 loops=1)
                     Index Cond: ((practice_id = '81e0cf09-e0a9-43dd-b7da-76b723f4d68d'::uuid) AND (date_of_service <= '2026-12-01'::date))
                     Heap Fetches: 0
                     Buffers: shared hit=78
               ->  Hash (actual time=0.298..0.299 rows=200 loops=1)
                     Buckets: 1024  Batches: 1  Memory Usage: 19kB
                     Buffers: shared hit=65
                     ->  Bitmap Heap Scan on insurance_policies ip (actual time=0.043..0.246 rows=200 loops=1)
                           Recheck Cond: (practice_id = '81e0cf09-e0a9-43dd-b7da-76b723f4d68d'::uuid)
                           Heap Blocks: exact=62
                           Buffers: shared hit=65
                           ->  Bitmap Index Scan on insurance_policies_practice_id_patient_id_id_key (actual time=0.029..0.030 rows=200 loops=1)
                                 Index Cond: (practice_id = '81e0cf09-e0a9-43dd-b7da-76b723f4d68d'::uuid)
                                 Buffers: shared hit=3
 Planning:
   Buffers: shared hit=428
 Planning Time: 1.197 ms
 Execution Time: 7.563 ms
```

## Summary

| | Before | After |
|---|---|---|
| Access path for `claims` | Bitmap Index Scan + Bitmap Heap Scan | Index Only Scan, 0 heap fetches |
| Shared buffers touched (total) | 6,685 | 149 |
| Buffers for the `claims` scan | 6,614 | 78 |
| Execution time (warm) | ~23-29 ms | ~5-8 ms |

The buffer count is the number that matters most: it is the work Postgres does, and it does not
depend on how fast this machine is. It drops about 45x because the index holds only open claims and
only the columns the report needs.

### Notes

- Index-only scans rely on the visibility map, so they work best on a table that autovacuum keeps
  up with. On a write-heavy table some heap fetches will appear; the index is still much smaller
  than the table.
- The `insurance_policies` side (200 rows for this practice) is cheap either way, so it was left alone.
- The e2e test `reports.e2e-spec.ts` checks that the planner can use this index for the report's predicate.
