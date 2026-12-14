import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('payment_allocations')
export class PaymentAllocation {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ name: 'practice_id', type: 'uuid' }) practiceId!: string;
  @Column({ name: 'payment_id', type: 'uuid' }) paymentId!: string;
  @Column({ name: 'claim_line_id', type: 'uuid' }) claimLineId!: string;
  @Column({ name: 'amount_cents', type: 'integer' }) amountCents!: number;
}
