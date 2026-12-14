import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsEnum,
  IsInt,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/pagination.dto';
import { IsCalendarDate } from '../../common/validators';
import { ClaimStatus } from '../claim-status';

export class CreateClaimLineDto {
  @ApiProperty({ example: 'D1110', description: 'CDT procedure code' })
  @Matches(/^D\d{4}$/, { message: 'cdtCode must look like D1110' })
  cdtCode!: string;

  @ApiPropertyOptional({ example: '14', description: 'Universal tooth number 1-32 or A-T' })
  @IsOptional()
  @Matches(/^([1-9]|[12]\d|3[0-2]|[A-T])$/, { message: 'toothNumber must be 1-32 or A-T' })
  toothNumber?: string;

  @ApiPropertyOptional({ example: 'MO', description: 'Tooth surfaces (M, O, D, B, L, I, F)' })
  @IsOptional()
  @Matches(/^[MODBLIF]{1,5}$/, { message: 'surface must use the letters M, O, D, B, L, I, F' })
  surface?: string;

  @ApiProperty({ example: 9500, description: 'Charge in integer cents ($95.00 = 9500)' })
  @IsInt()
  @Min(1)
  @Max(10_000_000)
  chargeCents!: number;
}

export class CreateClaimDto {
  @ApiProperty() @IsUUID() patientId!: string;
  @ApiProperty() @IsUUID() policyId!: string;

  @ApiProperty({ example: '2026-11-20' })
  @IsCalendarDate()
  dateOfService!: string;

  @ApiProperty({ type: [CreateClaimLineDto] })
  @ValidateNested({ each: true })
  @Type(() => CreateClaimLineDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(50) // 837D allows 50 service lines per claim
  lines!: CreateClaimLineDto[];
}

export class ListClaimsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ClaimStatus })
  @IsOptional()
  @IsEnum(ClaimStatus)
  status?: ClaimStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  patientId?: string;
}
