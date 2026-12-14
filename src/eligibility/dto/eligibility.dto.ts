import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { IsCalendarDate } from '../../common/validators';

export class CreateEligibilityCheckDto {
  @ApiProperty() @IsUUID() policyId!: string;

  @ApiPropertyOptional({ example: '2026-12-15', description: 'Defaults to today in the practice time zone' })
  @IsOptional()
  @IsCalendarDate()
  serviceDate?: string;
}
