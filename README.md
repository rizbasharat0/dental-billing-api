# dental-billing-api

A multi-tenant backend for US dental billing: patients and insurance, eligibility checks,
claims with a strict lifecycle, ERA (835) payment posting, and an A/R aging report.

> **Portfolio project.** This is not production software and it does not talk to any real payer.
> All clearinghouse traffic goes to a **mock clearinghouse** (`src/clearinghouse/mock-clearinghouse.ts`),
> and every practice, patient and payer in the demo data is fictional.

**Stack:** NestJS 11, TypeScript (strict), PostgreSQL 16, TypeORM 1.x with hand-written migrations,
BullMQ on Redis, class-validator DTOs, Swagger, Jest + supertest, Docker, GitHub Actions.

## Try it

**Live demo:** https://dental-billing-api-production.up.railway.app

- **Web UI** (the link above): pick a demo user on the sign-in page. As the biller, open a claim, get its
  remittance and post the payment; as front desk, check a patient's eligibility.
- **API** (Swagger): https://dental-billing-api-production.up.railway.app/docs. Open `POST /auth/login`,
  click **Try it out**, log in, copy `accessToken`, click **Authorize** and paste it. Then try
  `GET /reports/ar-aging` as the biller and as front desk (`403`).

| Role | Bright Smile Dental (demo) | Lakeside Family Dentistry (demo) |
|---|---|---|
| ADMIN | `admin@brightsmile.demo` | `admin@lakeside.demo` |
| BILLER | `biller@brightsmile.demo` | `biller@lakeside.demo` |
| FRONT_DESK | `frontdesk@brightsmile.demo` | `frontdesk@lakeside.demo` |

Password for every demo user: `DemoPass123!`. All data is fictional demo data and the clearinghouse
is a mock. The demo runs as one small container, so its data resets on restart, and the first
request after a quiet period may be slow. Health check: `/health`.

## What it does

- **Multi-tenancy.** Every row belongs to a practice. The practice always comes from the JWT, every
  query is filtered by it, and composite foreign keys `(practice_id, id)` make cross-practice
  references impossible even with raw SQL. Another practice's IDs return `404`.
- **Roles.** `ADMIN`, `BILLER`, `FRONT_DESK`. Front desk can register patients, add insurance and run
  eligibility checks, but cannot submit claims, post payments or see reports (`403`).
- **Eligibility (270/271)** and **claim submission (837D/277CA)** run as BullMQ jobs with retries
  and exponential backoff. Retries never double-submit a claim.
- **Claim state machine.** `DRAFT -> SUBMITTED -> ACCEPTED/REJECTED -> PAID/PARTIALLY_PAID/DENIED`.
  Anything else is `409 Conflict`.
- **Payments.** `POST /payments` with an `Idempotency-Key` header allocates an ERA across claim lines
  in one transaction with `SELECT ... FOR UPDATE`, rejects over-allocation, updates claim status and
  writes the audit log. Money is integer cents everywhere.
- **A/R aging.** `GET /reports/ar-aging` buckets open balances into 0-30 / 31-60 / 61-90 / 90+ days
  with one SQL query (CTEs + join), backed by a partial covering index.
  Real before/after plans: [docs/QUERY_PLANS.md](docs/QUERY_PLANS.md).
- **Audit log** of every change, written in the same transaction as the change.

## Web UI

A small React app (`web/`, built with Vite into `public/` and served by the API at `/`) on top of the
same endpoints. It shows what each role can do: billers and admins see money owed by insurer, split
by age, and work claims through the lifecycle; front desk registers patients and checks eligibility.

![A/R overview: total owed and each insurer's balance split by age](docs/screenshots/overview.png)

![Claim panel: lifecycle steps, procedures and the ERA ready to post](docs/screenshots/claim.png)

The UI is a client of the API, not a second source of truth: role rules are enforced by the API
guards, and the UI only hides what a role can't use.

## Architecture

```mermaid
flowchart LR
    client[API client / Swagger UI] -->|HTTPS + JWT| api

    subgraph api[NestJS API process]
        guards[JwtAuthGuard + RolesGuard<br/>tenant context from JWT]
        modules[Patients / Claims / Payments<br/>Eligibility / Reports / Audit]
        workers[BullMQ workers<br/>eligibility, claim-submission]
        guards --> modules
    end

    modules -->|SQL, tenant-scoped| pg[(PostgreSQL 16)]
    modules -->|enqueue jobs| redis[(Redis)]
    redis --> workers
    workers -->|270 / 837D / 277CA| ch[ClearinghouseClient<br/>MockClearinghouse]
    workers --> pg
    modules -->|835 remittance| ch
```

The API and the workers run in the same process (Render's free tier has no background workers).
Splitting them is a deploy change, not a code change: the workers are ordinary Nest providers.

## Claim lifecycle

```mermaid
stateDiagram-v2
    [*] --> DRAFT: POST /claims
    DRAFT --> SUBMITTED: POST /claims/:id/submit
    SUBMITTED --> ACCEPTED: 277CA accepted (job)
    SUBMITTED --> REJECTED: 277CA rejected (job)
    ACCEPTED --> PAID: ERA pays in full
    ACCEPTED --> PARTIALLY_PAID: ERA pays part
    ACCEPTED --> DENIED: ERA denies
    PARTIALLY_PAID --> PARTIALLY_PAID: another partial ERA
    PARTIALLY_PAID --> PAID: ERA pays the rest
    REJECTED --> [*]
    PAID --> [*]
    DENIED --> [*]
```

The table of legal moves lives in one place: `src/claims/claim-state-machine.ts`.

## Design decisions

1. **Tenant comes from the token, never the request.** `JwtAuthGuard` builds the tenant context from
   the verified JWT. The global `ValidationPipe` uses `forbidNonWhitelisted`, so a `practiceId` in a
   body is a `400`, not something that gets ignored.
2. **The database enforces tenancy too.** Every child table references its parent with
   `(practice_id, parent_id)`, pointing at `UNIQUE (practice_id, id)`. A bug in application code still
   cannot link practice A's claim to practice B's patient. A claim's policy must also belong to the same
   patient: `FOREIGN KEY (practice_id, patient_id, policy_id)`.
3. **Explicit migrations, flat entities.** `synchronize` is always off. Entities are plain column
   mappings; relationships live in SQL where they can be enforced.
4. **Integer cents.** `integer` columns with `CHECK (paid_cents <= charge_cents)` and similar. The
   allocation logic is a pure function (`planAllocation`) that is unit-tested on its own.
5. **One transaction per payment.** Claim the idempotency key, lock claims then lines in id order,
   plan, write, audit. Any failure rolls back everything, including the key. Concurrent payments
   on the same claim queue behind the row lock instead of overpaying.
6. **Clearinghouse calls never happen in an HTTP request.** They are queued jobs. Each job checks state
   first, saves the clearinghouse claim ID as soon as it has one, and sends `submissionKey = claim id`,
   so a retry can't submit twice.
7. **Partial covering index for reporting.** Only open claims, only the columns the report reads:
   an index-only scan with zero heap fetches.

Walkthrough of the code in reading order: [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md).

## Run it locally

With Docker:

```bash
docker compose up --build
# http://localhost:3000/docs  (demo data is seeded automatically)
```

Without Docker (needs Node 22, PostgreSQL 16 and Redis running):

```bash
cp .env.example .env            # then edit DATABASE_URL / REDIS_URL / JWT_SECRET
npm ci
npm run build
set -a; . ./.env; set +a
npm run migrate
npm run seed
npm --prefix web ci && npm run build:web   # optional: the web UI, served at http://localhost:3000
npm start                       # API docs at http://localhost:3000/docs
```

Tests:

```bash
npm run lint
npm test                        # unit: state machine, allocation math, mock clearinghouse
npm run test:e2e                # e2e: real Postgres + Redis (defaults to dental_billing_test, Redis DB 1)
```

### Deploying (how the live demo runs)

The live demo is a single container on Railway (`railway.json`); `render.yaml` describes the
same setup as one free Render web service:

- `Dockerfile.all-in-one` builds the API and adds Postgres 16 and Redis to the same image.
- `scripts/start-all-in-one.sh` starts Postgres and Redis inside the container, then runs the
  usual entrypoint: migrations, the demo seed, and the API on `$PORT`. Memory is tuned to fit
  the free 512 MB instance.
- Trade-offs: the database lives in the container, so it resets whenever the service restarts
  (the seed runs again, so the demo logins always work). Free services sleep after 15 minutes
  without traffic, and the first request after that takes about a minute.

For a real deployment, use `./Dockerfile` with managed Postgres and Redis (set `DATABASE_URL`,
`REDIS_URL`, `DATABASE_SSL=true` for hosted Postgres, and `JWT_SECRET`).

Query plans: `psql "$DATABASE_URL" -f scripts/perf-data.sql` on an empty migrated database, then
`scripts/explain-ar-aging.sh`.

## Demo logins

The seed creates two practices with one user per role. Password for all of them: `DemoPass123!`
(demo data only).

| Practice | ADMIN | BILLER | FRONT_DESK |
|---|---|---|---|
| Bright Smile Dental (demo) | `admin@brightsmile.demo` | `biller@brightsmile.demo` | `frontdesk@brightsmile.demo` |
| Lakeside Family Dentistry (demo) | `admin@lakeside.demo` | `biller@lakeside.demo` | `frontdesk@lakeside.demo` |

## API overview

All routes except login, `/health` and `/docs` need `Authorization: Bearer <token>`.

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/auth/login` | public | Returns a JWT |
| GET | `/auth/me` | any | Current user |
| POST / GET | `/patients` | all three | List supports `lastName` prefix, `limit`, `offset` |
| GET | `/patients/:id` | all three | |
| POST / GET | `/patients/:id/policies` | all three | Payer, member ID, effective dates |
| POST | `/eligibility-checks` | all three | `202`; runs a 270/271 job |
| GET | `/eligibility-checks/:id` | all three | `PENDING` -> `ACTIVE` / `INACTIVE` / `ERROR` |
| POST | `/claims` | ADMIN, BILLER | Claim + CDT lines; validates dates |
| GET | `/claims`, `/claims/:id` | all three | Filter by `status`, `patientId` |
| POST | `/claims/:id/submit` | ADMIN, BILLER | `202`; queues the 837D; `409` unless DRAFT |
| GET | `/claims/:id/remittance` | ADMIN, BILLER | Mock 835 + a ready-to-post payment body |
| POST | `/payments` | ADMIN, BILLER | Needs `Idempotency-Key` |
| GET | `/payments/:id` | ADMIN, BILLER | With allocations |
| GET | `/reports/ar-aging` | ADMIN, BILLER | Optional `asOf=YYYY-MM-DD` |
| GET | `/audit-log` | ADMIN | Newest first |
| GET | `/health` | public | `200` when Postgres and Redis answer, else `503` |

Status codes: `400` bad input, `401` no/invalid token, `403` wrong role, `404` not found or another
practice's data, `409` illegal claim transition, `422` business rule (future date, outside coverage,
over-allocation, unbalanced ERA, idempotency key reused with a different body).

### Mock clearinghouse rules

So the demo is predictable:

- Member IDs starting with `INACTIVE` are not covered: the 271 says inactive, and claims are rejected.
- Member IDs starting with `DENY` are accepted, then denied on the 835.
- CDT codes outside a small known list (e.g. `D9999`) are rejected on the 277CA.
- The 835 pays 100% preventive/diagnostic, 80% basic, 50% crowns, in whole cents.
- Each call has random latency and, in the deployed demo, a 10% chance of a transient failure, which the job retries.

## Edge cases handled

- Date of service in the future, judged in the **practice's** time zone (a US practice at 9 pm is
  already "tomorrow" in UTC). Tested with a UTC+14 practice.
- Date of service before the policy starts or after it ends (both boundary days are inside).
- Policy that belongs to a different patient.
- Submitting a claim twice, or submitting a REJECTED/PAID claim: `409`.
- Clearinghouse failing after the claim was sent: the retry fetches the acknowledgement, it does not resend.
- All retries exhausted: claim stays `SUBMITTED` and a `claim.submission_failed` audit entry is written;
  eligibility becomes `ERROR`.
- Same `Idempotency-Key` sent again (including concurrently): same payment returned, posted once.
- Same key with a different body: `422`.
- A failed payment does not burn its idempotency key.
- Over-allocation, including against what earlier payments already paid; the ERA total not matching its lines;
  the same line twice in one ERA; paying and denying the same claim.
- Posting to a DRAFT/SUBMITTED/REJECTED/DENIED claim: `409`.
- Many payments racing on one claim: the total never exceeds the charge.
- A/R bucket edges at 30/31, 60/61, 90/91 days; paid, denied, rejected, draft and future-dated claims excluded;
  partially paid claims counted by remaining balance.
- Login timing does not reveal whether an email exists.

## Known limitations

Things a production system would need that are deliberately out of scope here:

- The claim is committed as `SUBMITTED` before its job is enqueued. If Redis is down at that moment,
  the job is missing. A transactional outbox would close this gap.
- No correction/resubmission flow for `REJECTED` claims, and no manual retry for a claim whose
  submission ran out of attempts.
- The mock keeps its 277CA results in memory, so a restart between "sent" and "acknowledged" leaves
  that job retrying until it fails.
- Access tokens only (no refresh tokens), no rate limiting, no user management endpoints.
- No real X12 parsing: the EDI transactions are modelled as JSON.

## Project layout

```
src/
  auth/            JWT login, global auth + roles guards
  common/          tenant context, validators, helpers
  config/          validated environment
  database/        data source, migrations, migrate + seed scripts
  patients/        patients + insurance policies
  eligibility/     270/271 requests and worker
  clearinghouse/   ClearinghouseClient interface + MockClearinghouse
  claims/          state machine, claims, submission worker
  payments/        ERA posting, allocation math
  reports/         A/R aging
  audit/           audit log
web/               React + Vite web UI, built into public/ and served at /
test/              e2e tests (real Postgres + Redis)
docs/              QUERY_PLANS.md, WALKTHROUGH.md
scripts/           perf data + EXPLAIN script
```

## License

[MIT](LICENSE) © 2026 Rizwan Basharat Ali
