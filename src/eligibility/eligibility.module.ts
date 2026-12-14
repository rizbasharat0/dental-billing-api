import { Module } from '@nestjs/common';
import { EligibilityController } from './eligibility.controller';
import { EligibilityProcessor } from './eligibility.processor';
import { EligibilityService } from './eligibility.service';

@Module({
  controllers: [EligibilityController],
  providers: [EligibilityService, EligibilityProcessor],
})
export class EligibilityModule {}
