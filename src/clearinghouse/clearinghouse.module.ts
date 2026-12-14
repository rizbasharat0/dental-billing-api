import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '../config/env.validation';
import { CLEARINGHOUSE } from './clearinghouse.client';
import { MockClearinghouse } from './mock-clearinghouse';

/** Binds the ClearinghouseClient interface to the mock. A real vendor would be another provider here. */
@Global()
@Module({
  providers: [
    {
      provide: CLEARINGHOUSE,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) =>
        new MockClearinghouse({
          latencyMs: config.get('CLEARINGHOUSE_LATENCY_MS', { infer: true }),
          failureRate: config.get('CLEARINGHOUSE_FAILURE_RATE', { infer: true }),
        }),
    },
  ],
  exports: [CLEARINGHOUSE],
})
export class ClearinghouseModule {}
