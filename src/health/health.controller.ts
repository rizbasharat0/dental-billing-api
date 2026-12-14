import { InjectQueue } from '@nestjs/bullmq';
import { Controller, Get, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { Response } from 'express';
import { DataSource } from 'typeorm';
import { Public } from '../auth/decorators';
import { ELIGIBILITY_QUEUE } from '../queues/queues';

@ApiTags('health')
@Controller()
export class HealthController {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectQueue(ELIGIBILITY_QUEUE) private readonly queue: Queue,
  ) {}

  /** Used by Render's health check: 200 only when Postgres and Redis both answer. */
  @Public()
  @Get('health')
  async health(@Res({ passthrough: true }) res: Response) {
    const [database, redis] = await Promise.all([
      this.db.query('SELECT 1').then(() => 'up', () => 'down'),
      // Any round-trip proves Redis is reachable.
      this.queue.getJobCounts('waiting').then(() => 'up', () => 'down'),
    ]);
    const ok = database === 'up' && redis === 'up';
    res.status(ok ? 200 : 503);
    return { status: ok ? 'ok' : 'degraded', database, redis, uptimeSeconds: Math.round(process.uptime()) };
  }

  @Public()
  @Get()
  root() {
    return { name: 'dental-billing-api', docs: '/docs', health: '/health' };
  }
}
