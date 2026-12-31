import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Task 0.5. Table descriptions live in docs/database.md. */
export class InitialSchema1798675200000 implements MigrationInterface {
  name = 'InitialSchema1798675200000';

  async up(db: QueryRunner): Promise<void> {
    await db.query(`
      CREATE TABLE users (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email         text NOT NULL,
        password_hash text,
        google_sub    text UNIQUE,
        name          text NOT NULL,
        role          text NOT NULL DEFAULT 'user'   CHECK (role IN ('user', 'admin')),
        status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'locked')),
        failed_logins integer NOT NULL DEFAULT 0,
        locked_until  timestamptz,
        created_at    timestamptz NOT NULL DEFAULT now(),
        last_login_at timestamptz,
        CONSTRAINT users_has_login CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL)
      );
      CREATE UNIQUE INDEX users_email_key ON users (lower(email));

      CREATE TABLE sessions (
        token_hash text PRIMARY KEY,
        user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL
      );
      CREATE INDEX sessions_user_idx ON sessions (user_id);

      CREATE TABLE password_reset_tokens (
        token_hash text PRIMARY KEY,
        user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        used_at    timestamptz
      );
      CREATE INDEX password_reset_tokens_user_idx ON password_reset_tokens (user_id);

      CREATE TABLE files (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id      uuid NOT NULL REFERENCES users ON DELETE CASCADE,
        original_name text NOT NULL,
        size_bytes    bigint NOT NULL CHECK (size_bytes >= 0),
        rows          integer CHECK (rows >= 0),
        mime          text NOT NULL,
        storage_key   text NOT NULL UNIQUE,
        created_at    timestamptz NOT NULL DEFAULT now(),
        deleted_at    timestamptz
      );
      CREATE INDEX files_owner_idx ON files (owner_id, created_at DESC);

      CREATE TABLE jobs (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id         uuid NOT NULL REFERENCES users ON DELETE CASCADE,
        status           text NOT NULL DEFAULT 'queued'
                         CHECK (status IN ('queued', 'running', 'done', 'error')),
        rules            jsonb NOT NULL DEFAULT '{}',
        raw_rows         integer CHECK (raw_rows >= 0),
        clean_rows       integer CHECK (clean_rows >= 0),
        summary_json     jsonb,
        exported_formats text[] NOT NULL DEFAULT '{}',
        error_message    text,
        created_at       timestamptz NOT NULL DEFAULT now(),
        finished_at      timestamptz
      );
      CREATE INDEX jobs_owner_idx ON jobs (owner_id, created_at DESC);
      CREATE INDEX jobs_created_idx ON jobs (created_at DESC);

      CREATE TABLE job_files (
        job_id     uuid NOT NULL REFERENCES jobs ON DELETE CASCADE,
        file_id    uuid NOT NULL REFERENCES files ON DELETE CASCADE,
        position   integer NOT NULL,
        branch     text NOT NULL,
        column_map jsonb NOT NULL,
        PRIMARY KEY (job_id, file_id)
      );
      CREATE INDEX job_files_file_idx ON job_files (file_id);

      CREATE TABLE tickets (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        number         integer GENERATED ALWAYS AS IDENTITY (START WITH 100) UNIQUE,
        owner_id       uuid NOT NULL REFERENCES users ON DELETE CASCADE,
        type           text NOT NULL
                       CHECK (type IN ('file', 'export', 'ui', 'suggestion', 'other')),
        title          text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
        context        text NOT NULL DEFAULT '',
        attachment_key text,
        status         text NOT NULL DEFAULT 'new'
                       CHECK (status IN ('new', 'in_progress', 'resolved')),
        has_unread_reply boolean NOT NULL DEFAULT false,
        created_at     timestamptz NOT NULL DEFAULT now(),
        updated_at     timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX tickets_owner_idx ON tickets (owner_id, created_at DESC);
      CREATE INDEX tickets_status_idx ON tickets (status, created_at DESC);

      CREATE TABLE ticket_messages (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        ticket_id  uuid NOT NULL REFERENCES tickets ON DELETE CASCADE,
        author_id  uuid REFERENCES users ON DELETE SET NULL,
        body       text NOT NULL CHECK (char_length(body) > 0),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX ticket_messages_ticket_idx ON ticket_messages (ticket_id, created_at);

      CREATE TABLE audit_logs (
        id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        actor_id     uuid REFERENCES users ON DELETE SET NULL,
        action       text NOT NULL,
        target_type  text,
        target_id    text,
        target_label text NOT NULL DEFAULT '',
        ip           inet,
        created_at   timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX audit_logs_created_idx ON audit_logs (created_at DESC);
    `);
  }

  async down(db: QueryRunner): Promise<void> {
    await db.query(`
      DROP TABLE audit_logs, ticket_messages, tickets, job_files, jobs, files,
                 password_reset_tokens, sessions, users;
    `);
  }
}
