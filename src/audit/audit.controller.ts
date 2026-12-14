import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/decorators';
import { PaginationQueryDto } from '../common/pagination.dto';
import { Role } from '../common/roles';
import { CurrentUser, TenantContext } from '../common/tenant-context';
import { AuditService } from './audit.service';

@ApiTags('audit')
@ApiBearerAuth()
@Controller('audit-log')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @Roles(Role.ADMIN)
  list(@CurrentUser() ctx: TenantContext, @Query() page: PaginationQueryDto) {
    return this.audit.list(ctx.practiceId, page.limit, page.offset);
  }
}
