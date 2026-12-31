import { isIPv6 } from 'node:net';
import { HttpException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditService } from '../audit/audit.module.js';
import { hashToken } from './sessions.service.js';

const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

/** One IPv6 customer gets a whole /64 to pick addresses from, so that counts as one client. */
export function clientKey(ip: string): string {
  if (!isIPv6(ip) || ip.includes('.')) return ip.replace(/^::ffff:/i, '');
  const [head, tail] = ip
    .split('::')
    .map((part) => part.split(':').filter(Boolean));
  const zeros = tail ? Array(8 - head.length - tail.length).fill('0') : [];
  const groups = [...head, ...zeros, ...(tail ?? [])].slice(0, 4);
  return `${groups.map((group) => parseInt(group, 16).toString(16)).join(':')}::/64`;
}

/**
 * Counts wrong passwords per account and IP together. Per account alone, a stranger could
 * lock anyone out by typing wrong passwords on purpose.
 */
@Injectable()
export class LoginAttemptsService {
  constructor(
    private readonly db: DataSource,
    private readonly audit: AuditService,
  ) {}

  /**
   * Counts the attempt as failed before the password is checked, so that many requests at
   * once cannot get extra tries. Attempts during the lock do not make it longer.
   */
  async start(account: string, ip: string, exists: boolean): Promise<void> {
    const [row]: { failures: number; minutes: number }[] = await this.db.query(
      `INSERT INTO login_attempts AS a (account_hash, ip, failures, expires_at)
       VALUES ($1, $2, 1, now() + make_interval(mins => $3))
       ON CONFLICT (account_hash, ip) DO UPDATE SET
         failures = CASE WHEN a.expires_at <= now() THEN 1 ELSE a.failures + 1 END,
         expires_at = CASE WHEN a.expires_at > now() AND a.failures >= $4
           THEN a.expires_at ELSE excluded.expires_at END
       RETURNING failures, ceil(extract(epoch FROM expires_at - now()) / 60)::int AS minutes`,
      [hashToken(account), clientKey(ip), LOCK_MINUTES, MAX_FAILURES],
    );
    if (row.failures <= MAX_FAILURES) return;
    // Once per lock, and never what was typed when it matches no account.
    if (row.failures === MAX_FAILURES + 1 && exists) {
      await this.audit.log(null, 'login_blocked', {
        targetType: 'user',
        targetLabel: account,
        ip,
      });
    }
    throw new HttpException(
      `Bạn đã nhập sai quá ${MAX_FAILURES} lần. Thử lại sau ${row.minutes} phút.`,
      429,
    );
  }

  /** After the right password (this IP) or a password reset (every IP). */
  async clear(account: string, ip?: string): Promise<void> {
    await this.db.query(
      `DELETE FROM login_attempts
       WHERE account_hash = $1 AND ($2::text IS NULL OR ip = $2) OR expires_at < now()`,
      [hashToken(account), ip === undefined ? null : clientKey(ip)],
    );
  }
}
