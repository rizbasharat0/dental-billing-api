import { BadRequestException, Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiHeader, ApiTags, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import { Response } from 'express';
import { Roles } from '../auth/decorators';
import { Role } from '../common/roles';
import { CurrentUser, TenantContext } from '../common/tenant-context';
import { CreatePaymentDto } from './dto/payment.dto';
import { PaymentsService } from './payments.service';

@ApiTags('payments')
@ApiBearerAuth()
@Controller('payments')
@Roles(Role.ADMIN, Role.BILLER)
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Unique per payment; retries reuse it' })
  @ApiConflictResponse({ description: 'A claim is not in a payable status' })
  @ApiUnprocessableEntityResponse({ description: 'Over-allocation, unbalanced ERA, or key reused with a different body' })
  async post(
    @CurrentUser() ctx: TenantContext,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: CreatePaymentDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!idempotencyKey || !/^[\x21-\x7e]{1,255}$/.test(idempotencyKey)) {
      throw new BadRequestException('Idempotency-Key header is required (1-255 visible ASCII characters)');
    }
    const { replayed, payment } = await this.payments.post(ctx, idempotencyKey, dto);
    res.status(201).setHeader('Idempotent-Replayed', String(replayed));
    return payment;
  }

  @Get(':id')
  get(@CurrentUser() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.get(ctx, id);
  }
}
