import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsCalendarDate } from '../../common/validators';

export class AllocationDto {
  @ApiProperty() @IsUUID() claimLineId!: string;

  @ApiProperty({ example: 7600, description: 'Integer cents' })
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  amountCents!: number;
}

/** An ERA (835) as posted by a biller: one payer payment split across claim lines. */
export class CreatePaymentDto {
  @ApiProperty({ example: 'Aetna Dental' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  payerName!: string;

  @ApiProperty({ example: 'ERA-1234567890', description: 'EFT trace / check number from the 835' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  traceNumber!: string;

  @ApiProperty({ example: 7600, description: 'Total payment in integer cents; must equal the sum of allocations' })
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  amountCents!: number;

  @ApiProperty({ example: '2026-12-10' })
  @IsCalendarDate()
  receivedOn!: string;

  @ApiProperty({ type: [AllocationDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations!: AllocationDto[];

  @ApiPropertyOptional({ type: [String], description: 'Claims the payer denied on this ERA' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  deniedClaimIds?: string[];
}
