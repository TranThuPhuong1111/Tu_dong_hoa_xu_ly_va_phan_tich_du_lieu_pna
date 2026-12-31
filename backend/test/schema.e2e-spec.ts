import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/database/data-source.js';

const TABLES = [
  'audit_logs',
  'files',
  'job_files',
  'jobs',
  'login_attempts',
  'password_reset_tokens',
  'rate_limits',
  'sessions',
  'ticket_messages',
  'tickets',
  'users',
];

describe('migrations', () => {
  let db: DataSource;

  const tables = async () =>
    (
      await db.query(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name <> 'migrations' ORDER BY 1`,
      )
    ).map((row: { table_name: string }) => row.table_name);

  const addUser = async (email: string): Promise<string> =>
    (
      await db.query(
        `INSERT INTO users (email, name, password_hash) VALUES ($1, 'Test', 'x') RETURNING id`,
        [email],
      )
    )[0].id;

  beforeAll(async () => {
    db = await new DataSource(dataSourceOptions()).initialize();
    await db.dropDatabase();
    await db.runMigrations();
  });
  afterAll(() => db.destroy());

  it('creates every table, and reverts cleanly', async () => {
    expect(await tables()).toEqual(TABLES);
    for (const _ of db.migrations) await db.undoLastMigration();
    expect(await tables()).toEqual([]);
    await db.runMigrations();
    expect(await tables()).toEqual(TABLES);
  });

  it('rejects a duplicate email regardless of case', async () => {
    await addUser('lan@demo.vn');
    await expect(addUser('LAN@demo.vn')).rejects.toThrow('users_email_key');
  });

  it('rejects an unknown role and an account with no way to log in', async () => {
    const id = await addUser('role@demo.vn');
    await expect(
      db.query(`UPDATE users SET role = 'root' WHERE id = $1`, [id]),
    ).rejects.toThrow('users_role_check');
    await expect(
      db.query(
        `INSERT INTO users (email, name) VALUES ('none@demo.vn', 'Test')`,
      ),
    ).rejects.toThrow('users_has_login');
  });

  it('removes files and jobs with their owner but keeps the audit trail', async () => {
    const id = await addUser('gone@demo.vn');
    await db.query(
      `INSERT INTO files (owner_id, original_name, size_bytes, mime, storage_key)
       VALUES ($1, 'a.csv', 1, 'text/csv', 'k1')`,
      [id],
    );
    await db.query(`INSERT INTO jobs (owner_id) VALUES ($1)`, [id]);
    await db.query(
      `INSERT INTO audit_logs (actor_id, action) VALUES ($1, 'login')`,
      [id],
    );

    await db.query(`DELETE FROM users WHERE id = $1`, [id]);

    expect(
      await db.query(`SELECT 1 FROM files WHERE owner_id = $1`, [id]),
    ).toEqual([]);
    expect(
      await db.query(`SELECT 1 FROM jobs WHERE owner_id = $1`, [id]),
    ).toEqual([]);
    expect(await db.query(`SELECT actor_id, action FROM audit_logs`)).toEqual([
      { actor_id: null, action: 'login' },
    ]);
  });
});
