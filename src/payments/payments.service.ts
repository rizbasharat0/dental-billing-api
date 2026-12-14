import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { ClaimStatus } from '../claims/claim-status';
import { sha256, stableStringify } from '../common/stable-hash';
import { TenantContext } from '../common/tenant-context';
import { planAllocation } from './allocation';
import { CreatePaymentDto } from './dto/payment.dto';
import { PaymentAllocation } from './payment-allocation.entity';
import { Payment } from './payment.entity';

@Injectable()
export class PaymentsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly audit: AuditService,
  ) {}

  /**
   * Posts an ERA payment. Everything happens in ONE transaction:
   *   1. claim the Idempotency-Key (unique index on practice_id, idempotency_key)
   *   2. lock the affected claims and lines (SELECT ... FOR UPDATE, in id order)
   *   3. plan the allocation (pure function: balances, over-allocation, statuses)
   *   4. write allocations, line/claim balances, claim statuses and the audit log
   * Any error rolls the whole thing back, including the idempotency key.
   */
  async post(ctx: TenantContext, idempotencyKey: string, dto: CreatePaymentDto) {
    const deniedClaimIds = dto.deniedClaimIds ?? [];
    if (dto.allocations.length === 0 && deniedClaimIds.length === 0) {
      throw new UnprocessableEntityException('A payment needs at least one allocation or denial');
    }
    const requestHash = sha256(stableStringify({ ...dto, deniedClaimIds }));

    const paymentId = await this.db.transaction(async (m) => {
      // If another request already used this key, this INSERT waits for it to
      // commit and then inserts nothing. That is what makes concurrent retries safe.
      const inserted: { id: string }[] = await m.query(
        `INSERT INTO payments
           (practice_id, idempotency_key, request_hash, payer_name, trace_number, amount_cents, received_on, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (practice_id, idempotency_key) DO NOTHING
         RETURNING id`,
        [
          ctx.practiceId,
          idempotencyKey,
          requestHash,
          dto.payerName,
          dto.traceNumber,
          dto.amountCents,
          dto.receivedOn,
          ctx.userId,
        ],
      );
      if (inserted.length === 0) return null; // key already used: replay below
      const id = inserted[0].id;
      await this.allocate(m, ctx, id, dto, deniedClaimIds);
      return id;
    });

    if (paymentId) return { replayed: false, payment: await this.get(ctx, paymentId) };
    return { replayed: true, payment: await this.replay(ctx, idempotencyKey, requestHash) };
  }

  private async allocate(
    m: EntityManager,
    ctx: TenantContext,
    paymentId: string,
    dto: CreatePaymentDto,
    deniedClaimIds: string[],
  ) {
    const lineIds = dto.allocations.map((a) => a.claimLineId);

    // Lock parent claims first, always in id order, so two payments touching the
    // same claims queue up behind each other instead of deadlocking.
    const claims: { id: string; status: ClaimStatus; total_charge_cents: number; paid_cents: number }[] =
      await m.query(
        `SELECT id, status, total_charge_cents, paid_cents
           FROM claims
          WHERE practice_id = $1
            AND (id = ANY($2::uuid[])
                 OR id IN (SELECT claim_id FROM claim_lines WHERE practice_id = $1 AND id = ANY($3::uuid[])))
          ORDER BY id
          FOR UPDATE`,
        [ctx.practiceId, deniedClaimIds, lineIds],
      );
    const lines: { id: string; claim_id: string; charge_cents: number; paid_cents: number }[] = await m.query(
      `SELECT id, claim_id, charge_cents, paid_cents
         FROM claim_lines
        WHERE practice_id = $1 AND id = ANY($2::uuid[])
        ORDER BY id
        FOR UPDATE`,
      [ctx.practiceId, lineIds],
    );

    // Tenant scoping means another practice's IDs simply aren't found.
    if (lines.length !== new Set(lineIds).size) throw new NotFoundException('One or more claim lines not found');
    const foundClaims = new Set(claims.map((c) => c.id));
    if (deniedClaimIds.some((id) => !foundClaims.has(id))) throw new NotFoundException('Claim not found');

    const plan = planAllocation(
      { amountCents: dto.amountCents, allocations: dto.allocations, deniedClaimIds },
      claims.map((c) => ({ id: c.id, status: c.status, totalChargeCents: c.total_charge_cents, paidCents: c.paid_cents })),
      lines.map((l) => ({ id: l.id, claimId: l.claim_id, chargeCents: l.charge_cents, paidCents: l.paid_cents })),
    );

    if (dto.allocations.length > 0) {
      await m.query(
        `INSERT INTO payment_allocations (practice_id, payment_id, claim_line_id, amount_cents)
         SELECT $1, $2, v.line_id, v.amount FROM unnest($3::uuid[], $4::int[]) AS v(line_id, amount)`,
        [ctx.practiceId, paymentId, lineIds, dto.allocations.map((a) => a.amountCents)],
      );
      await m.query(
        `UPDATE claim_lines cl SET paid_cents = v.paid
           FROM unnest($2::uuid[], $3::int[]) AS v(id, paid)
          WHERE cl.practice_id = $1 AND cl.id = v.id`,
        [ctx.practiceId, plan.lines.map((l) => l.id), plan.lines.map((l) => l.paidCents)],
      );
    }
    await m.query(
      `UPDATE claims c SET paid_cents = v.paid, status = v.status::claim_status, updated_at = now()
         FROM unnest($2::uuid[], $3::int[], $4::text[]) AS v(id, paid, status)
        WHERE c.practice_id = $1 AND c.id = v.id`,
      [
        ctx.practiceId,
        plan.claims.map((c) => c.id),
        plan.claims.map((c) => c.paidCents),
        plan.claims.map((c) => c.to),
      ],
    );

    await this.audit.record(m, {
      practiceId: ctx.practiceId,
      userId: ctx.userId,
      action: 'payment.posted',
      entityType: 'payment',
      entityId: paymentId,
      details: { amountCents: dto.amountCents, traceNumber: dto.traceNumber, lineCount: lineIds.length },
    });
    for (const c of plan.claims) {
      await this.audit.record(m, {
        practiceId: ctx.practiceId,
        userId: ctx.userId,
        action: 'claim.status_changed',
        entityType: 'claim',
        entityId: c.id,
        details: { from: c.from, to: c.to, paidCents: c.paidCents, paymentId },
      });
    }
  }

  /** Same key + same body: return the original result. Same key + different body: refuse. */
  private async replay(ctx: TenantContext, idempotencyKey: string, requestHash: string) {
    const existing = await this.db
      .getRepository(Payment)
      .createQueryBuilder('p')
      .addSelect('p.requestHash')
      .where('p.practiceId = :practiceId AND p.idempotencyKey = :idempotencyKey', {
        practiceId: ctx.practiceId,
        idempotencyKey,
      })
      .getOneOrFail();
    if (existing.requestHash !== requestHash) {
      throw new UnprocessableEntityException('Idempotency-Key was already used with a different request body');
    }
    return this.get(ctx, existing.id);
  }

  async get(ctx: TenantContext, id: string) {
    const payment = await this.db.getRepository(Payment).findOneBy({ id, practiceId: ctx.practiceId });
    if (!payment) throw new NotFoundException('Payment not found');
    const allocations = await this.db
      .getRepository(PaymentAllocation)
      .find({ where: { paymentId: id, practiceId: ctx.practiceId } });
    return { ...payment, allocations };
  }
}
