import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { CLEARINGHOUSE, ClearinghouseClient } from '../clearinghouse/clearinghouse.client';
import { CLAIM_SUBMISSION_QUEUE, ClaimSubmissionJob, WORKER_OPTIONS } from '../queues/queues';
import { assertTransition } from './claim-state-machine';
import { ClaimStatus } from './claim-status';
import { Claim } from './claim.entity';
import { ClaimsService } from './claims.service';

/**
 * Sends a SUBMITTED claim to the clearinghouse (837D) and records the 277CA.
 *
 * Retry safety (BullMQ may run this several times for one claim):
 *  1. If the claim is no longer SUBMITTED, a previous attempt finished: do nothing.
 *  2. The clearinghouse claim ID is saved as soon as the 837D is accepted, so a
 *     retry skips straight to the acknowledgement step instead of re-sending.
 *  3. The submission carries submissionKey = claim id, so even a crash between
 *     "sent" and "saved" is de-duplicated by the clearinghouse.
 */
@Processor(CLAIM_SUBMISSION_QUEUE, WORKER_OPTIONS)
export class ClaimSubmissionProcessor extends WorkerHost {
  private readonly logger = new Logger(ClaimSubmissionProcessor.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(CLEARINGHOUSE) private readonly clearinghouse: ClearinghouseClient,
    private readonly claims: ClaimsService,
    private readonly audit: AuditService,
  ) {
    super();
  }

  async process(job: Job<ClaimSubmissionJob>): Promise<{ outcome: string }> {
    const { practiceId, claimId } = job.data;
    const claims = this.db.getRepository(Claim);

    const claim = await claims.findOneBy({ id: claimId, practiceId });
    if (!claim || claim.status !== ClaimStatus.SUBMITTED) return { outcome: 'skipped' };
    await claims.increment({ id: claimId, practiceId }, 'submissionAttempts', 1);

    let clearinghouseClaimId = claim.clearinghouseClaimId;
    if (!clearinghouseClaimId) {
      const payload = await this.claims.build837D(this.db.manager, practiceId, claimId);
      const receipt = await this.clearinghouse.submitClaim(payload);
      clearinghouseClaimId = receipt.clearinghouseClaimId;
      await claims.update({ id: claimId, practiceId }, { clearinghouseClaimId });
    }

    const ack = await this.clearinghouse.getClaimAcknowledgement(clearinghouseClaimId);
    const next = ack.status === 'ACCEPTED' ? ClaimStatus.ACCEPTED : ClaimStatus.REJECTED;

    return this.db.transaction(async (m) => {
      const locked = await m.findOne(Claim, {
        where: { id: claimId, practiceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked || locked.status !== ClaimStatus.SUBMITTED) return { outcome: 'skipped' };
      assertTransition(locked.status, next);
      locked.status = next;
      locked.rejectionReason = ack.rejectionReason;
      await m.save(locked);
      await this.audit.record(m, {
        practiceId,
        userId: null,
        action: next === ClaimStatus.ACCEPTED ? 'claim.accepted' : 'claim.rejected',
        entityType: 'claim',
        entityId: claimId,
        details: { clearinghouseClaimId, rejectionReason: ack.rejectionReason, attempt: job.attemptsMade + 1 },
      });
      return { outcome: next };
    });
  }

  /** After the last retry the claim stays SUBMITTED for manual follow-up; the failure is audited. */
  @OnWorkerEvent('failed')
  async onFailed(job: Job<ClaimSubmissionJob> | undefined, error: Error) {
    if (!job) return;
    const finalAttempt = job.attemptsMade >= (job.opts.attempts ?? 1);
    this.logger.warn(`Claim ${job.data.claimId} attempt ${job.attemptsMade} failed: ${error.message}`);
    if (!finalAttempt) return;
    await this.audit.record(this.db.manager, {
      practiceId: job.data.practiceId,
      userId: null,
      action: 'claim.submission_failed',
      entityType: 'claim',
      entityId: job.data.claimId,
      details: { error: error.message, attempts: job.attemptsMade },
    });
  }
}
