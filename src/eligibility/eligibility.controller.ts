import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators';
import { Role } from '../common/roles';
import { CurrentUser, TenantContext } from '../common/tenant-context';
import { CreateEligibilityCheckDto } from './dto/eligibility.dto';
import { EligibilityService } from './eligibility.service';

@ApiTags('eligibility')
@ApiBearerAuth()
@Controller('eligibility-checks')
@Roles(Role.ADMIN, Role.BILLER, Role.FRONT_DESK)
export class EligibilityController {
  constructor(private readonly eligibility: EligibilityService) {}

  @Post()
  @HttpCode(202)
  request(@CurrentUser() ctx: TenantContext, @Body() dto: CreateEligibilityCheckDto) {
    return this.eligibility.request(ctx, dto);
  }

  @Get(':id')
  get(@CurrentUser() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.eligibility.get(ctx, id);
  }
}
