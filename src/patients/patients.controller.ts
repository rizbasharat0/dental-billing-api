import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators';
import { Role } from '../common/roles';
import { CurrentUser, TenantContext } from '../common/tenant-context';
import { CreatePatientDto, ListPatientsQueryDto } from './dto/patient.dto';
import { CreatePolicyDto } from './dto/policy.dto';
import { PatientsService } from './patients.service';

@ApiTags('patients')
@ApiBearerAuth()
@Controller('patients')
// All three roles work with patients and their insurance.
@Roles(Role.ADMIN, Role.BILLER, Role.FRONT_DESK)
export class PatientsController {
  constructor(private readonly patients: PatientsService) {}

  @Post()
  create(@CurrentUser() ctx: TenantContext, @Body() dto: CreatePatientDto) {
    return this.patients.create(ctx, dto);
  }

  @Get()
  list(@CurrentUser() ctx: TenantContext, @Query() q: ListPatientsQueryDto) {
    return this.patients.list(ctx, q);
  }

  @Get(':id')
  get(@CurrentUser() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.patients.get(ctx, id);
  }

  @Post(':id/policies')
  createPolicy(
    @CurrentUser() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePolicyDto,
  ) {
    return this.patients.createPolicy(ctx, id, dto);
  }

  @Get(':id/policies')
  listPolicies(@CurrentUser() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.patients.listPolicies(ctx, id);
  }
}
