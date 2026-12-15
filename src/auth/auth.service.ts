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

  /** The signed-in user plus their practice's name, for the UI header. */
  async me(ctx: TenantContext) {
    const [row] = await this.users.query(
      `SELECT u.id, u.email, u.full_name, u.role, u.practice_id, p.name AS practice_name
         FROM users u JOIN practices p ON p.id = u.practice_id
        WHERE u.id = $1 AND u.practice_id = $2`,
      [ctx.userId, ctx.practiceId],
    );
    if (!row) throw new UnauthorizedException();
    return {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      role: row.role,
      practiceId: row.practice_id,
      practiceName: row.practice_name,
    };
  }
}
