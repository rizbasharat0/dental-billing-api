import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '../config/env.validation';
import { redisConnectionFromUrl } from '../config/app-config';
import { CLAIM_SUBMISSION_QUEUE, ELIGIBILITY_QUEUE } from './queues';

type Config = ConfigService<EnvironmentVariables, true>;

/** Retries with exponential backoff: delay, 2x delay, 4x delay, ... */
const retryPolicy = (config: Config) => ({
  defaultJobOptions: {
    attempts: config.get('QUEUE_ATTEMPTS', { infer: true }),
    backoff: { type: 'exponential', delay: config.get('QUEUE_BACKOFF_MS', { infer: true }) },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  },
});

@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: Config) => ({
        connection: redisConnectionFromUrl(config.get('REDIS_URL', { infer: true })),
      }),
    }),
    BullModule.registerQueueAsync(
      { name: ELIGIBILITY_QUEUE, inject: [ConfigService], useFactory: retryPolicy },
      { name: CLAIM_SUBMISSION_QUEUE, inject: [ConfigService], useFactory: retryPolicy },
    ),
  ],
  exports: [BullModule],
})
export class QueuesModule {}
