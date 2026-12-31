import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Task 5.4. Counts per account and IP replace the never used per-account columns. */
export class LoginAttempts1798761600000 implements MigrationInterface {
  name = 'LoginAttempts1798761600000';

  async up(db: QueryRunner): Promise<void> {
    await db.query(`
      CREATE TABLE login_attempts (
        account_hash text NOT NULL,
        ip           text NOT NULL,
        failures     integer NOT NULL,
        expires_at   timestamptz NOT NULL,
        PRIMARY KEY (account_hash, ip)
      );
      CREATE INDEX login_attempts_expires_idx ON login_attempts (expires_at);
      ALTER TABLE users DROP COLUMN failed_logins, DROP COLUMN locked_until;
    `);
  }

  async down(db: QueryRunner): Promise<void> {
    await db.query(`
      ALTER TABLE users
        ADD COLUMN failed_logins integer NOT NULL DEFAULT 0,
        ADD COLUMN locked_until timestamptz;
      DROP TABLE login_attempts;
    `);
  }
}
