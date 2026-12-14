import { Module } from '@nestjs/common';
import { PatientsModule } from '../patients/patients.module';
import { ClaimSubmissionProcessor } from './claim-submission.processor';
import { ClaimsController } from './claims.controller';
import { ClaimsService } from './claims.service';

@Module({
  imports: [PatientsModule],
  controllers: [ClaimsController],
  providers: [ClaimsService, ClaimSubmissionProcessor],
  exports: [ClaimsService],
})
export class ClaimsModule {}
