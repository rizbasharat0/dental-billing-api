import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, ILike } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { practiceToday } from '../common/practice-today';
import { TenantContext } from '../common/tenant-context';
import { CreatePatientDto, ListPatientsQueryDto } from './dto/patient.dto';
import { CreatePolicyDto } from './dto/policy.dto';
import { InsurancePolicy } from './insurance-policy.entity';
import { Patient } from './patient.entity';

@Injectable()
export class PatientsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly audit: AuditService,
  ) {}

  async create(ctx: TenantContext, dto: CreatePatientDto): Promise<Patient> {
    return this.db.transaction(async (m) => {
      if (dto.dateOfBirth > (await practiceToday(m, ctx.practiceId))) {
        throw new UnprocessableEntityException('dateOfBirth cannot be in the future');
      }
      const patient = await m.save(m.create(Patient, { ...dto, practiceId: ctx.practiceId }));
      await this.audit.record(m, {
        practiceId: ctx.practiceId,
        userId: ctx.userId,
        action: 'patient.created',
        entityType: 'patient',
        entityId: patient.id,
      });
      return patient;
    });
  }

  list(ctx: TenantContext, q: ListPatientsQueryDto) {
    return this.db.getRepository(Patient).find({
      where: {
        practiceId: ctx.practiceId,
        ...(q.lastName ? { lastName: ILike(`${escapeLike(q.lastName)}%`) } : {}),
      },
      order: { lastName: 'ASC', firstName: 'ASC', id: 'ASC' },
      take: q.limit,
      skip: q.offset,
    });
  }

  /** Every lookup is scoped by practice_id: another practice's id is simply "not found". */
  async get(ctx: TenantContext, id: string, m: EntityManager = this.db.manager): Promise<Patient> {
    const patient = await m.findOne(Patient, { where: { id, practiceId: ctx.practiceId } });
    if (!patient) throw new NotFoundException('Patient not found');
    return patient;
  }

  async createPolicy(ctx: TenantContext, patientId: string, dto: CreatePolicyDto) {
    if (dto.effectiveTo && dto.effectiveTo < dto.effectiveFrom) {
      throw new UnprocessableEntityException('effectiveTo must be on or after effectiveFrom');
    }
    return this.db.transaction(async (m) => {
      await this.get(ctx, patientId, m);
      const policy = await m.save(
        m.create(InsurancePolicy, {
          ...dto,
          groupNumber: dto.groupNumber ?? null,
          effectiveTo: dto.effectiveTo ?? null,
          patientId,
          practiceId: ctx.practiceId,
        }),
      );
      await this.audit.record(m, {
        practiceId: ctx.practiceId,
        userId: ctx.userId,
        action: 'policy.created',
        entityType: 'insurance_policy',
        entityId: policy.id,
        details: { patientId, payerId: dto.payerId },
      });
      return policy;
    });
  }

  async listPolicies(ctx: TenantContext, patientId: string) {
    await this.get(ctx, patientId);
    return this.db.getRepository(InsurancePolicy).find({
      where: { practiceId: ctx.practiceId, patientId },
      order: { effectiveFrom: 'DESC' },
    });
  }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}
