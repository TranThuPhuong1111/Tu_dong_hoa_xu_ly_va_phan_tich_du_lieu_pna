import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Requests per IP to the public endpoints that create accounts or send mail. */
export class RateLimits1798848000000 implements MigrationInterface {
  name = 'RateLimits1798848000000';

  async up(db: QueryRunner): Promise<void> {
    await db.query(`
      CREATE TABLE rate_limits (
        action     text NOT NULL,
        ip         text NOT NULL,
        hits       integer NOT NULL,
        expires_at timestamptz NOT NULL,
        PRIMARY KEY (action, ip)
      );
      CREATE INDEX rate_limits_expires_idx ON rate_limits (expires_at);
    `);
  }

  async down(db: QueryRunner): Promise<void> {
    await db.query(`DROP TABLE rate_limits`);
  }
}
