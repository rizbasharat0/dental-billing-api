import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { CLEARINGHOUSE, ClaimSubmission837D, ClearinghouseClient } from '../clearinghouse/clearinghouse.client';
import { practiceToday } from '../common/practice-today';
import { TenantContext } from '../common/tenant-context';
import { InsurancePolicy } from '../patients/insurance-policy.entity';
import { PatientsService } from '../patients/patients.service';
import { CLAIM_SUBMISSION_QUEUE, ClaimSubmissionJob, claimSubmissionJobId } from '../queues/queues';
import { ClaimLine } from './claim-line.entity';
import { assertTransition } from './claim-state-machine';
import { ClaimStatus } from './claim-status';
import { Claim } from './claim.entity';
import { CreateClaimDto, ListClaimsQueryDto } from './dto/claim.dto';

@Injectable()
export class ClaimsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectQueue(CLAIM_SUBMISSION_QUEUE) private readonly submissionQueue: Queue<ClaimSubmissionJob>,
    @Inject(CLEARINGHOUSE) private readonly clearinghouse: ClearinghouseClient,
    private readonly patients: PatientsService,
    private readonly audit: AuditService,
  ) {}

  async create(ctx: TenantContext, dto: CreateClaimDto) {
    return this.db.transaction(async (m) => {
      await this.patients.get(ctx, dto.patientId, m);
      const policy = await m.findOne(InsurancePolicy, {
        where: { id: dto.policyId, practiceId: ctx.practiceId },
      });
      if (!policy) throw new NotFoundException('Insurance policy not found');
      if (policy.patientId !== dto.patientId) {
        throw new UnprocessableEntityException('Policy does not belong to this patient');
      }

      // Plain string comparison is safe: all dates are YYYY-MM-DD.
      if (dto.dateOfService > (await practiceToday(m, ctx.practiceId))) {
        throw new UnprocessableEntityException('dateOfService cannot be in the future');
      }
      if (
        dto.dateOfService < policy.effectiveFrom ||
        (policy.effectiveTo !== null && dto.dateOfService > policy.effectiveTo)
      ) {
        throw new UnprocessableEntityException(
          `dateOfService ${dto.dateOfService} is outside the policy's effective dates ` +
            `(${policy.effectiveFrom} to ${policy.effectiveTo ?? 'open-ended'})`,
        );
      }

      const totalChargeCents = dto.lines.reduce((sum, l) => sum + l.chargeCents, 0);
      const claim = await m.save(
        m.create(Claim, {
          practiceId: ctx.practiceId,
          patientId: dto.patientId,
          policyId: dto.policyId,
          dateOfService: dto.dateOfService,
          status: ClaimStatus.DRAFT,
          totalChargeCents,
          paidCents: 0,
          submissionAttempts: 0,
          createdBy: ctx.userId,
        }),
      );
      const lines = await m.save(
        dto.lines.map((l, i) =>
          m.create(ClaimLine, {
            practiceId: ctx.practiceId,
            claimId: claim.id,
            lineNumber: i + 1,
            cdtCode: l.cdtCode,
            toothNumber: l.toothNumber ?? null,
            surface: l.surface ?? null,
            chargeCents: l.chargeCents,
            paidCents: 0,
          }),
        ),
      );
      await this.audit.record(m, {
        practiceId: ctx.practiceId,
        userId: ctx.userId,
        action: 'claim.created',
        entityType: 'claim',
        entityId: claim.id,
        details: { totalChargeCents, lineCount: lines.length },
      });
      return { ...claim, lines };
    });
  }

  list(ctx: TenantContext, q: ListClaimsQueryDto) {
    return this.db.getRepository(Claim).find({
      where: {
        practiceId: ctx.practiceId,
        ...(q.status ? { status: q.status } : {}),
        ...(q.patientId ? { patientId: q.patientId } : {}),
      },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: q.limit,
      skip: q.offset,
    });
  }

  async get(ctx: TenantContext, id: string) {
    const claim = await this.db.getRepository(Claim).findOne({ where: { id, practiceId: ctx.practiceId } });
    if (!claim) throw new NotFoundException('Claim not found');
    const lines = await this.db.getRepository(ClaimLine).find({
      where: { claimId: id, practiceId: ctx.practiceId },
      order: { lineNumber: 'ASC' },
    });
    return { ...claim, lines };
  }

  /**
   * DRAFT -> SUBMITTED, then hand off to the queue. The clearinghouse call
   * happens in ClaimSubmissionProcessor, never inside the HTTP request.
   */
  async submit(ctx: TenantContext, id: string) {
    const claim = await this.db.transaction(async (m) => {
      const locked = await m.findOne(Claim, {
        where: { id, practiceId: ctx.practiceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) throw new NotFoundException('Claim not found');
      assertTransition(locked.status, ClaimStatus.SUBMITTED); // 409 unless DRAFT
      locked.status = ClaimStatus.SUBMITTED;
      locked.submittedAt = new Date();
      await m.save(locked);
      await this.audit.record(m, {
        practiceId: ctx.practiceId,
        userId: ctx.userId,
        action: 'claim.submitted',
        entityType: 'claim',
        entityId: id,
      });
      return locked;
    });

    // Enqueued after commit so the worker never sees a claim that isn't SUBMITTED yet.
    await this.submissionQueue.add(
      'submit',
      { practiceId: ctx.practiceId, claimId: id },
      { jobId: claimSubmissionJobId(id) },
    );
    return claim;
  }

  /**
   * Fetches the (mock) 835 for an accepted claim and turns it into a ready-to-post
   * POST /payments body, so the ERA posting flow can be tried end to end.
   */
  async remittance(ctx: TenantContext, id: string) {
    const claim = await this.get(ctx, id);
    if (
      !claim.clearinghouseClaimId ||
      ![ClaimStatus.ACCEPTED, ClaimStatus.PARTIALLY_PAID].includes(claim.status)
    ) {
      throw new UnprocessableEntityException('Remittance is only available for ACCEPTED or PARTIALLY_PAID claims');
    }
    const submission = await this.build837D(this.db.manager, ctx.practiceId, id);
    const era = await this.clearinghouse.getRemittance(claim.clearinghouseClaimId, submission);

    const allocations = era.lines
      .map((eraLine) => {
        const line = claim.lines.find((l) => l.lineNumber === eraLine.lineNumber)!;
        // Never suggest more than what is still open on the line.
        return { claimLineId: line.id, amountCents: Math.min(eraLine.paidCents, line.chargeCents - line.paidCents) };
      })
      .filter((a) => a.amountCents > 0);

    return {
      remittance835: era,
      suggestedPayment: {
        payerName: (await this.db.getRepository(InsurancePolicy).findOneByOrFail({ id: claim.policyId, practiceId: ctx.practiceId })).payerName,
        traceNumber: era.traceNumber,
        receivedOn: era.paymentDate,
        amountCents: allocations.reduce((s, a) => s + a.amountCents, 0),
        allocations,
        deniedClaimIds: era.claimStatus === 'DENIED' ? [claim.id] : [],
      },
    };
  }

  /** Builds the 837D payload from the database. submissionKey = claim id, the idempotency key. */
  async build837D(m: EntityManager, practiceId: string, claimId: string): Promise<ClaimSubmission837D> {
    const [row] = await m.query(
      `SELECT c.date_of_service::text AS dos, c.total_charge_cents, pr.npi,
              ip.payer_id, ip.member_id, pt.first_name, pt.last_name, pt.date_of_birth::text AS dob
         FROM claims c
         JOIN practices pr ON pr.id = c.practice_id
         JOIN patients pt ON pt.practice_id = c.practice_id AND pt.id = c.patient_id
         JOIN insurance_policies ip ON ip.practice_id = c.practice_id AND ip.id = c.policy_id
        WHERE c.practice_id = $1 AND c.id = $2`,
      [practiceId, claimId],
    );
    if (!row) throw new NotFoundException('Claim not found');
    const lines = await m.find(ClaimLine, { where: { practiceId, claimId }, order: { lineNumber: 'ASC' } });
    return {
      submissionKey: claimId,
      providerNpi: row.npi,
      payerId: row.payer_id,
      memberId: row.member_id,
      patient: { firstName: row.first_name, lastName: row.last_name, dateOfBirth: row.dob },
      dateOfService: row.dos,
      totalChargeCents: row.total_charge_cents,
      lines: lines.map((l) => ({
        lineNumber: l.lineNumber,
        cdtCode: l.cdtCode,
        toothNumber: l.toothNumber,
        surface: l.surface,
        chargeCents: l.chargeCents,
      })),
    };
  }
}
