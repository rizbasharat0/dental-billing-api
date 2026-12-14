import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/pagination.dto';
import { IsCalendarDate } from '../../common/validators';

export class CreatePatientDto {
  @ApiProperty({ example: 'Maria' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName!: string;

  @ApiProperty({ example: 'Lopez' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName!: string;

  @ApiProperty({ example: '1988-04-12' })
  @IsCalendarDate()
  dateOfBirth!: string;
}

export class ListPatientsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Case-insensitive prefix match on last name' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  lastName?: string;
}
