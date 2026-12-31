import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, MoreThan, Repository } from 'typeorm';
import type { User } from '../users/user.entity.js';
import { Session } from './session.entity.js';

const HOUR_MS = 60 * 60 * 1000;
const SESSION_MS = 12 * HOUR_MS;
const REMEMBERED_SESSION_MS = 30 * 24 * HOUR_MS;

// The token is 256 random bits, so a fast unsalted hash is enough to protect a leaked table.
export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class SessionsService {
  constructor(
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
  ) {}

  async create(
    userId: string,
    remember: boolean,
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(
      Date.now() + (remember ? REMEMBERED_SESSION_MS : SESSION_MS),
    );
    await this.sessions.delete({ userId, expiresAt: LessThan(new Date()) });
    await this.sessions.insert({
      tokenHash: hashToken(token),
      userId,
      expiresAt,
    });
    return { token, expiresAt };
  }

  /** Checks the account on every request, so locking it takes effect at once. */
  async findUser(token: string): Promise<User | null> {
    const session = await this.sessions.findOne({
      where: { tokenHash: hashToken(token), expiresAt: MoreThan(new Date()) },
      relations: { user: true },
    });
    return session?.user.status === 'active' ? session.user : null;
  }

  async revoke(token: string): Promise<void> {
    await this.sessions.delete({ tokenHash: hashToken(token) });
  }
}
