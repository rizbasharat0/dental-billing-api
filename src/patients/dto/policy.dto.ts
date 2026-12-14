import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsCalendarDate } from '../../common/validators';

export class CreatePolicyDto {
  @ApiProperty({ example: '60054', description: 'Payer ID as used by the clearinghouse' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  payerId!: string;

  @ApiProperty({ example: 'Aetna Dental' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  payerName!: string;

  @ApiProperty({ example: 'W123456789' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  memberId!: string;

  @ApiPropertyOptional({ example: 'GRP-1001' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  groupNumber?: string;

  @ApiProperty({ example: '2026-01-01' })
  @IsCalendarDate()
  effectiveFrom!: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Omit for an open-ended policy' })
  @IsOptional()
  @IsCalendarDate()
  effectiveTo?: string;
}
