import { EligibilityResponse271 } from '../clearinghouse/clearinghouse.client';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export enum EligibilityStatus {
  PENDING = 'PENDING',
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  ERROR = 'ERROR',
}

@Entity('eligibility_checks')
export class EligibilityCheck {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'practice_id', type: 'uuid' }) practiceId!: string;
  @Column({ name: 'policy_id', type: 'uuid' }) policyId!: string;
  @Column({ name: 'service_date', type: 'date' }) serviceDate!: string;
  @Column({ type: 'enum', enum: EligibilityStatus, enumName: 'eligibility_status' }) status!: EligibilityStatus;
  @Column({ type: 'jsonb', nullable: true }) response!: EligibilityResponse271 | null;
  @Column({ type: 'text', nullable: true }) error!: string | null;
  @Column({ type: 'integer' }) attempts!: number;
  @Column({ name: 'requested_by', type: 'uuid' }) requestedBy!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt!: Date;
  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true }) completedAt!: Date | null;
}
