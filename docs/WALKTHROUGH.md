# Code walkthrough

A reading order for the codebase, then six design decisions worth being able to explain,
each pointing at the file and function where it lives.

## Reading order

1. **`src/database/migrations/1765700000000-InitialSchema.ts`**
   Start with the schema. Note `UNIQUE (practice_id, id)` on every tenant table and the composite
   foreign keys that point at it, the `CHECK` constraints on cents, and the enums for statuses and roles.
2. **`src/database/migrations/1765700000001-ArAgingIndex.ts`**
   The one reporting index, and why each part of it is there.
3. **`src/config/env.validation.ts`, `src/database/data-source.ts`**
   How the app refuses to boot with bad config, and the single DataSource definition shared by the
   app, the migration runner and the seed (`synchronize: false`).
4. **`src/app.module.ts`, `src/main.ts`, `src/swagger.ts`**
   Module wiring, the global `ValidationPipe`, the domain-error filter, Swagger, and binding to `PORT`.
5. **`src/auth/`**: `auth.service.ts` (`login`), `jwt-auth.guard.ts`, `roles.guard.ts`, `decorators.ts`,
   and `src/common/tenant-context.ts`. Every request after this point has a trusted `TenantContext`.
6. **`src/patients/patients.service.ts`**
   The simplest feature module. The pattern repeats everywhere: tenant-scoped lookups that return 404,
   a transaction, an audit entry in the same transaction.
7. **`src/clearinghouse/clearinghouse.client.ts`, then `mock-clearinghouse.ts`**
   The interface (270/271, 837D, 277CA, 835 as JSON) and the mock's deterministic rules and failure injection.
8. **`src/queues/queues.ts`, `src/queues/queues.module.ts`**
   Queue names, deterministic job IDs, retry policy (attempts + exponential backoff).
9. **`src/eligibility/`**: `eligibility.service.ts` (`request`), `eligibility.processor.ts` (`process`, `onFailed`).
10. **`src/claims/claim-state-machine.ts`**, then **`claims.service.ts`** (`create`, `submit`, `remittance`,
    `build837D`), then **`claim-submission.processor.ts`** (`process`, `onFailed`).
11. **`src/payments/allocation.ts`** (`planAllocation`), then **`payments.service.ts`** (`post`, `allocate`, `replay`)
    and **`payments.controller.ts`** (the `Idempotency-Key` header).
12. **`src/reports/ar-aging.sql.ts`** and **`reports.service.ts`** (`arAging`).
13. **`src/database/seed.ts`**: demo data that hits every status and every aging bucket.
14. **`web/src/`** (optional): the React UI. Start at `App.tsx` (routes per role), then `api.ts`
    (the fetch wrapper) and `pages/ClaimPanel.tsx` (submit, ERA, idempotent payment posting).
15. **Tests**: `src/**/*.spec.ts` for pure logic, then `test/*.e2e-spec.ts` against real Postgres and Redis.
    `test/helpers.ts` shows how fixtures are built.

## Six design decisions

### 1. Tenant isolation in two layers: the JWT and the schema

- **Where:** `src/auth/jwt-auth.guard.ts` → `JwtAuthGuard.canActivate`; `src/common/tenant-context.ts` → `CurrentUser`;
  `src/app.module.ts` (`ValidationPipe` with `forbidNonWhitelisted`); `src/database/migrations/1765700000000-InitialSchema.ts` → `up`.
- **What:** The practice ID comes only from the verified token. Services take a `TenantContext` and put
  `practice_id` in every `WHERE`. A body containing `practiceId` is rejected with 400. Underneath, composite
  foreign keys `(practice_id, parent_id) → parent(practice_id, id)` mean the database itself refuses a row that
  points across practices.
- **Why:** Application-level filtering is necessary but one missed `WHERE` leaks PHI. The schema is the
  backstop. Returning 404 (not 403) for another practice's IDs avoids confirming they exist.
- **Proof:** `test/tenancy-and-roles.e2e-spec.ts`, including a raw-SQL insert that fails on the foreign key.

### 2. The claim state machine is a lookup table

- **Where:** `src/claims/claim-state-machine.ts` → `TRANSITIONS`, `assertTransition`, `statusAfterPayment`;
  `src/common/domain-exception.filter.ts` → `DomainExceptionFilter`.
- **What:** One map of legal moves. Every status change in the codebase (submit, worker, payments) calls
  `assertTransition`, which throws a domain error that the filter turns into `409 Conflict`.
- **Why:** The rules are in one place, readable, and tested exhaustively (every from/to pair) in
  `claim-state-machine.spec.ts`. The domain code doesn't know about HTTP.

### 3. Clearinghouse work is queued, and retries are safe

- **Where:** `src/claims/claims.service.ts` → `submit`; `src/claims/claim-submission.processor.ts` → `process`;
  `src/queues/queues.ts` → `claimSubmissionJobId`; `src/clearinghouse/mock-clearinghouse.ts` → `submitClaim`.
- **What:** `submit` only changes the status and enqueues a job with a deterministic ID. The worker
  (a) skips if the claim is no longer `SUBMITTED`, (b) saves the clearinghouse claim ID as soon as the 837D is
  accepted so a retry goes straight to the 277CA step, and (c) sends `submissionKey = claim id` so the
  clearinghouse can de-duplicate. The final status change happens under a row lock.
- **Why:** External calls are slow and fail. Keeping them out of the request keeps the API fast, and the three
  checks make "at least once" job delivery behave like "exactly once" submission.
- **Proof:** `test/claims.e2e-spec.ts` → "retries transient failures with backoff and never submits twice"
  (3 attempts, 1 submission).

### 4. Posting a payment is one transaction with an idempotency key and row locks

- **Where:** `src/payments/payments.service.ts` → `post`, `allocate`, `replay`.
- **What:** Insert the payment with `ON CONFLICT (practice_id, idempotency_key) DO NOTHING`. If nothing was
  inserted, the key was used: return the stored payment if the request hash matches, else 422. Otherwise lock
  the claims and then the lines with `SELECT ... FOR UPDATE ORDER BY id`, plan, write allocations, balances,
  statuses and audit rows. Any error rolls back all of it, including the key.
- **Why:** Billers and integrations retry. The unique index makes a concurrent duplicate wait for the first
  request and then see its result. Locking in a fixed order prevents deadlocks between two ERAs touching the
  same claims. Two payments that would together overpay a line are serialised, and the second is rejected.
- **Proof:** `test/payments.e2e-spec.ts` → the `concurrency` block (two racers, eight racers, same key five times).

### 5. Money is integer cents, and the math is a pure function

- **Where:** `src/payments/allocation.ts` → `planAllocation`; `CHECK` constraints in the initial migration.
- **What:** All amounts are `integer` cents in the database and `number` integers in TypeScript (validated with
  `@IsInt`). `planAllocation` takes the locked rows and the request and returns new balances and statuses, or
  throws. It does no I/O.
- **Why:** Floats can't represent cents exactly. A pure function can be tested exhaustively without a database
  (`allocation.spec.ts`), and the `CHECK (paid_cents <= charge_cents)` constraints catch anything that slips past.

### 6. A partial covering index shaped like the report

- **Where:** `src/database/migrations/1765700000001-ArAgingIndex.ts`; `src/reports/ar-aging.sql.ts` → `AR_AGING_SQL`;
  `docs/QUERY_PLANS.md`.
- **What:** `(practice_id, date_of_service) INCLUDE (policy_id, total_charge_cents, paid_cents) WHERE status IN
  (open statuses)`. The `WHERE` in the query matches the index predicate exactly.
- **Why:** Tenant first (equality), then the range column. Closed claims are most of the table and never in A/R,
  so they are left out. Including the read columns lets Postgres answer from the index alone. On 500k claims:
  Index Only Scan, 0 heap fetches, buffers 6,685 → 149.
