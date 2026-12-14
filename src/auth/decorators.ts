import { SetMetadata } from '@nestjs/common';
import { Role } from '../common/roles';

export const IS_PUBLIC_KEY = 'isPublic';
/** Opt a route out of authentication (login, health). Everything else requires a JWT. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const ROLES_KEY = 'roles';
/** Restrict a route to the listed roles. Routes without @Roles allow any signed-in user. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
