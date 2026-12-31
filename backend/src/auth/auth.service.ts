import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { hash, verify } from 'argon2';
import { QueryFailedError, Repository } from 'typeorm';
import { User } from '../users/user.entity.js';
import type { AuthUser } from './decorators.js';
import type { LoginDto, RegisterDto } from './dto.js';
import { LoginAttemptsService } from './login-attempts.service.js';
import { assertHardToGuess } from './password-policy.js';

const UNIQUE_VIOLATION = '23505';

export const toAuthUser = ({ id, email, name, role }: User): AuthUser => ({
  id,
  email,
  name,
  role,
});

@Injectable()
export class AuthService {
  /** Checked when no account matches, so both cases take equally long to answer. */
  private readonly decoyHash = hash(randomUUID());

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly attempts: LoginAttemptsService,
  ) {}

  async register({ name, email, password }: RegisterDto): Promise<AuthUser> {
    assertHardToGuess(password, email);
    const passwordHash = await hash(password);
    try {
      const { identifiers } = await this.users.insert({
        name,
        email,
        passwordHash,
        // Registering also logs the person in.
        lastLoginAt: new Date(),
      });
      return { id: identifiers[0].id as string, email, name, role: 'user' };
    } catch (error) {
      // The unique index decides, so two requests at once cannot both succeed.
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === UNIQUE_VIOLATION
      ) {
        throw new ConflictException('Email đã được đăng ký.');
      }
      throw error;
    }
  }

  async login({ identifier, password }: LoginDto, ip = ''): Promise<AuthUser> {
    const user = await this.findByIdentifier(identifier);
    // The email and the login name of one account share one count.
    const account = user?.email ?? identifier;
    await this.attempts.start(account, ip, !!user);
    const valid = await verify(
      user?.passwordHash ?? (await this.decoyHash),
      password,
    );
    if (!user?.passwordHash || !valid) {
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng.');
    }
    await this.attempts.clear(account, ip);
    // Only someone who knows the password gets to learn that the account is locked.
    if (user.status === 'locked') {
      throw new ForbiddenException(
        'Tài khoản đã bị khóa. Liên hệ quản trị viên.',
      );
    }
    await this.users.update(user.id, { lastLoginAt: new Date() });
    return toAuthUser(user);
  }

  /** The login name is the part of the email before "@", and works only while it is unambiguous. */
  private async findByIdentifier(identifier: string): Promise<User | null> {
    const column = identifier.includes('@')
      ? 'lower(user.email)'
      : `split_part(lower(user.email), '@', 1)`;
    const matches = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where(`${column} = :identifier`, { identifier })
      .limit(2)
      .getMany();
    return matches.length === 1 ? matches[0] : null;
  }
}
