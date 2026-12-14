import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators';
import { Role } from '../common/roles';
import { CurrentUser, TenantContext } from '../common/tenant-context';
import { ClaimsService } from './claims.service';
import { CreateClaimDto, ListClaimsQueryDto } from './dto/claim.dto';

@ApiTags('claims')
@ApiBearerAuth()
@Controller('claims')
export class ClaimsController {
  constructor(private readonly claims: ClaimsService) {}

  @Post()
  @Roles(Role.ADMIN, Role.BILLER)
  create(@CurrentUser() ctx: TenantContext, @Body() dto: CreateClaimDto) {
    return this.claims.create(ctx, dto);
  }

  /** Front desk can look up claim status for a patient at the counter. */
  @Get()
  @Roles(Role.ADMIN, Role.BILLER, Role.FRONT_DESK)
  list(@CurrentUser() ctx: TenantContext, @Query() q: ListClaimsQueryDto) {
    return this.claims.list(ctx, q);
  }

  @Get(':id')
  @Roles(Role.ADMIN, Role.BILLER, Role.FRONT_DESK)
  get(@CurrentUser() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.claims.get(ctx, id);
  }

  @Post(':id/submit')
  @HttpCode(202)
  @Roles(Role.ADMIN, Role.BILLER)
  @ApiConflictResponse({ description: 'Claim is not in DRAFT' })
  submit(@CurrentUser() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.claims.submit(ctx, id);
  }

  @Get(':id/remittance')
  @Roles(Role.ADMIN, Role.BILLER)
  remittance(@CurrentUser() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.claims.remittance(ctx, id);
  }
}
