import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Role } from './roles';

/**
 * Who is making the request. Built ONLY from the verified JWT by JwtAuthGuard,
 * so practiceId can never come from the request body, query or headers.
 */
export interface TenantContext {
  userId: string;
  practiceId: string;
  role: Role;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContext => {
    const request = ctx.switchToHttp().getRequest<{ user?: TenantContext }>();
    if (!request.user) throw new Error('CurrentUser used on a route without JwtAuthGuard');
    return request.user;
  },
);
