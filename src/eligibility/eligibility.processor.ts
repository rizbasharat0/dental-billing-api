import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { CLEARINGHOUSE, ClearinghouseClient } from '../clearinghouse/clearinghouse.client';
import { ELIGIBILITY_QUEUE, EligibilityJob, WORKER_OPTIONS } from '../queues/queues';
import { EligibilityCheck, EligibilityStatus } from './eligibility-check.entity';

/** Runs the 270/271 exchange. Eligibility is read-only at the payer, so retries are naturally safe. */
@Processor(ELIGIBILITY_QUEUE, WORKER_OPTIONS)
export class EligibilityProcessor extends WorkerHost {
  private readonly logger = new Logger(EligibilityProcessor.name);

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(CLEARINGHOUSE) private readonly clearinghouse: ClearinghouseClient,
    private readonly audit: AuditService,
  ) {
    super();
  }

  async process(job: Job<EligibilityJob>): Promise<{ outcome: string }> {
    const { practiceId, eligibilityCheckId } = job.data;
    const checks = this.db.getRepository(EligibilityCheck);
    const check = await checks.findOneBy({ id: eligibilityCheckId, practiceId });
    if (!check || check.status !== EligibilityStatus.PENDING) return { outcome: 'skipped' };
    await checks.increment({ id: eligibilityCheckId, practiceId }, 'attempts', 1);

    const [row] = await this.db.query(
      `SELECT pr.npi, ip.payer_id, ip.member_id, pt.first_name, pt.last_name, pt.date_of_birth::text AS dob
         FROM insurance_policies ip
         JOIN practices pr ON pr.id = ip.practice_id
         JOIN patients pt ON pt.practice_id = ip.practice_id AND pt.id = ip.patient_id
        WHERE ip.practice_id = $1 AND ip.id = $2`,
      [practiceId, check.policyId],
    );

    const response = await this.clearinghouse.checkEligibility({
      traceId: eligibilityCheckId,
      providerNpi: row.npi,
      payerId: row.payer_id,
      memberId: row.member_id,
      patient: { firstName: row.first_name, lastName: row.last_name, dateOfBirth: row.dob },
      serviceDate: check.serviceDate,
    });

    const status = response.active ? EligibilityStatus.ACTIVE : EligibilityStatus.INACTIVE;
    await this.db.transaction(async (m) => {
      const locked = await m.findOne(EligibilityCheck, {
        where: { id: eligibilityCheckId, practiceId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked || locked.status !== EligibilityStatus.PENDING) return;
      Object.assign(locked, { status, response, completedAt: new Date() });
      await m.save(locked);
      await this.audit.record(m, {
        practiceId,
        userId: null,
        action: 'eligibility.completed',
        entityType: 'eligibility_check',
        entityId: eligibilityCheckId,
        details: { status },
      });
    });
    return { outcome: status };
  }

  /** Out of retries: mark the check ERROR so the front desk knows to call the payer. */
  @OnWorkerEvent('failed')
  async onFailed(job: Job<EligibilityJob> | undefined, error: Error) {
    if (!job) return;
    this.logger.warn(`Eligibility ${job.data.eligibilityCheckId} attempt ${job.attemptsMade} failed: ${error.message}`);
    if (job.attemptsMade < (job.opts.attempts ?? 1)) return;
    await this.db.getRepository(EligibilityCheck).update(
      { id: job.data.eligibilityCheckId, practiceId: job.data.practiceId, status: EligibilityStatus.PENDING },
      { status: EligibilityStatus.ERROR, error: error.message, completedAt: new Date() },
    );
  }
}
