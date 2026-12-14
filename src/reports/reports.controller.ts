import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { Roles } from '../auth/decorators';
import { Role } from '../common/roles';
import { CurrentUser, TenantContext } from '../common/tenant-context';
import { IsCalendarDate } from '../common/validators';
import { ReportsService } from './reports.service';

class ArAgingQueryDto {
  @ApiPropertyOptional({ example: '2026-12-14', description: 'Defaults to today in the practice time zone' })
  @IsOptional()
  @IsCalendarDate()
  asOf?: string;
}

@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
@Roles(Role.ADMIN, Role.BILLER)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('ar-aging')
  arAging(@CurrentUser() ctx: TenantContext, @Query() q: ArAgingQueryDto) {
    return this.reports.arAging(ctx, q.asOf);
  }
}
