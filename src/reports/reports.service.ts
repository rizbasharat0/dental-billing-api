import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { practiceToday } from '../common/practice-today';
import { TenantContext } from '../common/tenant-context';
import { AR_AGING_SQL } from './ar-aging.sql';

interface AgingRow {
  payer_name: string;
  days_0_30: string; // bigint arrives as a string from pg
  days_31_60: string;
  days_61_90: string;
  days_90_plus: string;
  total: string;
  claim_count: number;
}

export interface AgingBuckets {
  days0To30Cents: number;
  days31To60Cents: number;
  days61To90Cents: number;
  days90PlusCents: number;
  totalCents: number;
  claimCount: number;
}

@Injectable()
export class ReportsService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async arAging(ctx: TenantContext, asOf?: string) {
    const asOfDate = asOf ?? (await practiceToday(this.db.manager, ctx.practiceId));
    const rows: AgingRow[] = await this.db.query(AR_AGING_SQL, [ctx.practiceId, asOfDate]);

    const byPayer = rows.map((r) => ({
      payerName: r.payer_name,
      days0To30Cents: Number(r.days_0_30),
      days31To60Cents: Number(r.days_31_60),
      days61To90Cents: Number(r.days_61_90),
      days90PlusCents: Number(r.days_90_plus),
      totalCents: Number(r.total),
      claimCount: r.claim_count,
    }));

    const totals = byPayer.reduce<AgingBuckets>(
      (t, p) => ({
        days0To30Cents: t.days0To30Cents + p.days0To30Cents,
        days31To60Cents: t.days31To60Cents + p.days31To60Cents,
        days61To90Cents: t.days61To90Cents + p.days61To90Cents,
        days90PlusCents: t.days90PlusCents + p.days90PlusCents,
        totalCents: t.totalCents + p.totalCents,
        claimCount: t.claimCount + p.claimCount,
      }),
      { days0To30Cents: 0, days31To60Cents: 0, days61To90Cents: 0, days90PlusCents: 0, totalCents: 0, claimCount: 0 },
    );

    return { asOf: asOfDate, currency: 'USD', totals, byPayer };
  }
}
