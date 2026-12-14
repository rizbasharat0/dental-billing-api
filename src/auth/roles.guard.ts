import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../common/roles';
import { TenantContext } from '../common/tenant-context';
import { ROLES_KEY } from './decorators';

/** Global guard that runs after JwtAuthGuard and enforces @Roles(...). */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const { user } = context.switchToHttp().getRequest<{ user?: TenantContext }>();
    if (!user || !required.includes(user.role)) {
      throw new ForbiddenException('Your role cannot perform this action');
    }
    return true;
  }
}
