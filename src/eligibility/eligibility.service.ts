import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { practiceToday } from '../common/practice-today';
import { TenantContext } from '../common/tenant-context';
import { InsurancePolicy } from '../patients/insurance-policy.entity';
import { ELIGIBILITY_QUEUE, EligibilityJob, eligibilityJobId } from '../queues/queues';
import { CreateEligibilityCheckDto } from './dto/eligibility.dto';
import { EligibilityCheck, EligibilityStatus } from './eligibility-check.entity';

@Injectable()
export class EligibilityService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectQueue(ELIGIBILITY_QUEUE) private readonly queue: Queue<EligibilityJob>,
    private readonly audit: AuditService,
  ) {}

  /** Records a PENDING check and queues the 270. The client polls GET /eligibility-checks/:id. */
  async request(ctx: TenantContext, dto: CreateEligibilityCheckDto) {
    const check = await this.db.transaction(async (m) => {
      const policy = await m.findOne(InsurancePolicy, { where: { id: dto.policyId, practiceId: ctx.practiceId } });
      if (!policy) throw new NotFoundException('Insurance policy not found');
      const serviceDate = dto.serviceDate ?? (await practiceToday(m, ctx.practiceId));
      const created = await m.save(
        m.create(EligibilityCheck, {
          practiceId: ctx.practiceId,
          policyId: dto.policyId,
          serviceDate,
          status: EligibilityStatus.PENDING,
          response: null,
          attempts: 0,
          requestedBy: ctx.userId,
        }),
      );
      await this.audit.record(m, {
        practiceId: ctx.practiceId,
        userId: ctx.userId,
        action: 'eligibility.requested',
        entityType: 'eligibility_check',
        entityId: created.id,
        details: { policyId: dto.policyId, serviceDate },
      });
      return created;
    });
    await this.queue.add(
      'check',
      { practiceId: ctx.practiceId, eligibilityCheckId: check.id },
      { jobId: eligibilityJobId(check.id) },
    );
    return check;
  }

  async get(ctx: TenantContext, id: string) {
    const check = await this.db
      .getRepository(EligibilityCheck)
      .findOne({ where: { id, practiceId: ctx.practiceId } });
    if (!check) throw new NotFoundException('Eligibility check not found');
    return check;
  }
}
