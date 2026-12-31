import { HttpException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { clientKey } from './login-attempts.service.js';

/** Requests an hour. High enough for a classroom or an office behind one address. */
const HOURLY_LIMITS = { register: 20, forgot_password: 10 };

@Injectable()
export class RateLimitService {
  constructor(private readonly db: DataSource) {}

  async check(action: keyof typeof HOURLY_LIMITS, ip = ''): Promise<void> {
    const [row]: { hits: number; minutes: number }[] = await this.db.query(
      `INSERT INTO rate_limits AS r (action, ip, hits, expires_at)
       VALUES ($1, $2, 1, now() + interval '1 hour')
       ON CONFLICT (action, ip) DO UPDATE SET
         hits = CASE WHEN r.expires_at <= now() THEN 1 ELSE r.hits + 1 END,
         expires_at = CASE WHEN r.expires_at <= now()
           THEN excluded.expires_at ELSE r.expires_at END
       RETURNING hits, ceil(extract(epoch FROM expires_at - now()) / 60)::int AS minutes`,
      [action, clientKey(ip)],
    );
    if (row.hits === 1) {
      await this.db.query(`DELETE FROM rate_limits WHERE expires_at < now()`);
    }
    if (row.hits > HOURLY_LIMITS[action]) {
      throw new HttpException(
        `Bạn đã thử quá nhiều lần. Thử lại sau ${row.minutes} phút.`,
        429,
      );
    }
  }
}
