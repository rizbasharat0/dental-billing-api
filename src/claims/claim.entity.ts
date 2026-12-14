import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ClaimStatus } from './claim-status';

@Entity('claims')
export class Claim {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'practice_id', type: 'uuid' }) practiceId!: string;
  @Column({ name: 'patient_id', type: 'uuid' }) patientId!: string;
  @Column({ name: 'policy_id', type: 'uuid' }) policyId!: string;
  @Column({ type: 'enum', enum: ClaimStatus, enumName: 'claim_status' }) status!: ClaimStatus;
  @Column({ name: 'date_of_service', type: 'date' }) dateOfService!: string;
  @Column({ name: 'total_charge_cents', type: 'integer' }) totalChargeCents!: number;
  @Column({ name: 'paid_cents', type: 'integer' }) paidCents!: number;
  @Column({ name: 'clearinghouse_claim_id', type: 'text', nullable: true }) clearinghouseClaimId!: string | null;
  @Column({ name: 'rejection_reason', type: 'text', nullable: true }) rejectionReason!: string | null;
  @Column({ name: 'submission_attempts', type: 'integer' }) submissionAttempts!: number;
  @Column({ name: 'submitted_at', type: 'timestamptz', nullable: true }) submittedAt!: Date | null;
  @Column({ name: 'created_by', type: 'uuid' }) createdBy!: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt!: Date;
}
