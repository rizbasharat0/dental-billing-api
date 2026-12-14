import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('claim_lines')
export class ClaimLine {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'practice_id', type: 'uuid' }) practiceId!: string;
  @Column({ name: 'claim_id', type: 'uuid' }) claimId!: string;
  @Column({ name: 'line_number', type: 'integer' }) lineNumber!: number;
  @Column({ name: 'cdt_code', type: 'char', length: 5 }) cdtCode!: string;
  @Column({ name: 'tooth_number', type: 'text', nullable: true }) toothNumber!: string | null;
  @Column({ type: 'text', nullable: true }) surface!: string | null;
  @Column({ name: 'charge_cents', type: 'integer' }) chargeCents!: number;
  @Column({ name: 'paid_cents', type: 'integer' }) paidCents!: number;
}
