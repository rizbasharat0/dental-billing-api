import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { EnvironmentVariables } from '../config/env.validation';
import { TenantContext } from '../common/tenant-context';
import { JwtPayload } from './jwt-auth.guard';
import { User } from './user.entity';

// A real bcrypt hash of a throwaway string, compared when the email is unknown so that
// "no such user" and "wrong password" take the same time.
const DUMMY_HASH = '$2b$10$Dz/uW5/IRUb0hoPY0EkLY.KYR8IraZxAnnJVuS6FfT5JlP8DnaE9i';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async login(email: string, password: string) {
    const user = await this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('lower(u.email) = lower(:email)', { email })
      .getOne();

    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new UnauthorizedException('Invalid email or password');

    const payload: JwtPayload = { sub: user.id, practiceId: user.practiceId, role: user.role };
    return {
      accessToken: await this.jwt.signAsync(payload),
      tokenType: 'Bearer',
      expiresIn: this.config.get('JWT_EXPIRES_IN', { infer: true }),
    };
  }

  async me(ctx: TenantContext) {
    return this.users.findOneOrFail({ where: { id: ctx.userId, practiceId: ctx.practiceId } });
  }
}
