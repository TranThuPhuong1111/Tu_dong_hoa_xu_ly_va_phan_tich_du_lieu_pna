import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/core/configure-app.js';

const PASSWORD = 'lan-hoa-sen';
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

describe('admin', () => {
  let app: NestExpressApplication;
  let db: DataSource;
  /** Cookies and ids of one admin and two users, made fresh for every test. */
  let admin: { id: string; cookie: string };
  let lan: { id: string; cookie: string };
  let duc: { id: string; cookie: string };

  const get = (path: string, cookie = admin.cookie) =>
    request(app.getHttpServer())
      .get(`/api/admin/${path}`)
      .set('Cookie', cookie);
  const patch = (path: string, body: object, cookie = admin.cookie) =>
    request(app.getHttpServer())
      .patch(`/api/admin/${path}`)
      .set('Cookie', cookie)
      .send(body);
  const me = (cookie: string) =>
    request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookie);

  const register = async (name: string, email: string) => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ name, email, password: PASSWORD })
      .expect(201);
    const [cookie] = res.headers['set-cookie'] as unknown as string[];
    return { id: res.body.id as string, cookie: cookie.split(';')[0] };
  };
  const audit = (): Promise<{ action: string; target_label: string }[]> =>
    db.query(
      `SELECT action, target_label FROM audit_logs
       WHERE action NOT IN ('register', 'login') ORDER BY id`,
    );
  const addJob = async (
    ownerId: string,
    { createdAt = 'now()', names = ['a.csv'], status = 'done' } = {},
  ): Promise<string> => {
    const [job] = await db.query(
      `INSERT INTO jobs (owner_id, status, raw_rows, clean_rows, summary_json, exported_formats, created_at)
       VALUES ($1, $2, $3, $4, '{"revenue": 123456789}', '{xlsx}', ${createdAt}) RETURNING id`,
      status === 'done'
        ? [ownerId, status, 100, 90]
        : [ownerId, status, null, null],
    );
    for (const [position, name] of names.entries()) {
      await db.query(
        `WITH f AS (
           INSERT INTO files (owner_id, original_name, size_bytes, rows, mime, storage_key)
           VALUES ($1, $2, 3000000000, 50, 'text/csv', 'secret-key-' || gen_random_uuid()) RETURNING id
         )
         INSERT INTO job_files (job_id, file_id, position, branch, column_map)
         SELECT $3, f.id, $4, 'Hà Nội', '{}' FROM f`,
        [ownerId, name, job.id, position],
      );
    }
    return job.id;
  };
  const addTicket = async (
    ownerId: string,
    title: string,
    status = 'new',
  ): Promise<{ id: string; number: number }> => {
    const [ticket] = await db.query(
      `INSERT INTO tickets (owner_id, type, title, status) VALUES ($1, 'file', $2, $3) RETURNING id, number`,
      [ownerId, title, status],
    );
    await db.query(
      `INSERT INTO ticket_messages (ticket_id, author_id, body) VALUES ($1, $2, 'Không đọc được file.')`,
      [ticket.id, ownerId],
    );
    return ticket;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DataSource);
    await db.dropDatabase();
    await db.runMigrations();
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await db.query('TRUNCATE users, audit_logs, rate_limits CASCADE');
    admin = await register('Ngô Quang Minh', 'admin@demo.vn');
    await db.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [admin.id]);
    lan = await register('Nguyễn Thị Lan', 'lan@demo.vn');
    duc = await register('Trần Minh Đức', 'duc@demo.vn');
  });

  describe('access', () => {
    it.each(['stats', 'users', 'files', 'tickets', 'audit-logs'])(
      'GET /admin/%s is for admins only',
      async (path) => {
        await get(path, '').expect(401);
        await get(path, lan.cookie).expect(403);
        await get(path).expect(200);
        expect(await audit()).toEqual([
          { action: 'access_denied', target_label: `GET /api/admin/${path}` },
        ]);
      },
    );

    it('users cannot change accounts or tickets', async () => {
      const ticket = await addTicket(lan.id, 'Lỗi');
      await patch(`users/${lan.id}`, { role: 'admin' }, lan.cookie).expect(403);
      await patch(
        `tickets/${ticket.id}`,
        { status: 'resolved' },
        lan.cookie,
      ).expect(403);
      await me(lan.cookie).expect(200, {
        id: lan.id,
        email: 'lan@demo.vn',
        name: 'Nguyễn Thị Lan',
        role: 'user',
      });
    });
  });

  describe('GET /admin/stats', () => {
    it('TC-19: matches the database', async () => {
      await db.query(
        `UPDATE users SET status = 'locked', last_login_at = now() - interval '8 days' WHERE id = $1`,
        [duc.id],
      );
      await db.query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [
        lan.id,
      ]);
      await addJob(lan.id);
      await addJob(lan.id, { status: 'error' });
      await addJob(duc.id, { createdAt: `now() - interval '20 days'` });
      await addTicket(lan.id, 'Mới');
      await addTicket(lan.id, 'Đang làm', 'in_progress');
      await addTicket(lan.id, 'Xong', 'resolved');

      const { body } = await get('stats').expect(200);
      expect(body).toMatchObject({
        users: 2,
        lockedUsers: 1,
        activeUsers: 1,
        jobs: 3,
        rows: 200,
        openTickets: 2,
        newTickets: 1,
      });
      expect(body.jobsByDay).toHaveLength(14);
      expect(body.jobsByDay.at(-1).count).toBe(2);
      expect(
        body.jobsByDay.reduce(
          (n: number, d: { count: number }) => n + d.count,
          0,
        ),
      ).toBe(2);
      expect(body.usersByMonth).toHaveLength(6);
      expect(body.usersByMonth.at(-1).count).toBe(2);
      expect(body.recentTickets.map((t: { title: string }) => t.title)).toEqual(
        ['Đang làm', 'Mới'],
      );
    });

    it('answers with zeros on an empty system', async () => {
      await db.query(`DELETE FROM users WHERE id <> $1`, [admin.id]);
      const { body } = await get('stats').expect(200);
      expect(body).toMatchObject({ users: 0, jobs: 0, rows: 0, newTickets: 0 });
      expect(body.recentTickets).toEqual([]);
    });

    it('counts days on the Vietnamese calendar', async () => {
      // 00:30 in Vietnam is still the previous day in UTC.
      await addJob(lan.id, {
        createdAt: `(date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh')
                     - interval '3 days' + interval '30 minutes') AT TIME ZONE 'Asia/Ho_Chi_Minh'`,
      });
      const [{ day }] = await db.query(
        `SELECT to_char((now() AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '3 days', 'YYYY-MM-DD') AS day`,
      );
      const { body } = await get('stats').expect(200);
      expect(body.jobsByDay.at(-4)).toEqual({ date: day, count: 1 });
    });
  });

  describe('users', () => {
    it('lists every account without any secret', async () => {
      await addJob(lan.id);
      await db.query(
        `INSERT INTO users (email, name, google_sub) VALUES ('g@demo.vn', 'Gia Huy', 'google-1')`,
      );
      const res = await get('users').expect(200);
      expect(res.body).toHaveLength(4);
      expect(res.body.find((u: { id: string }) => u.id === lan.id)).toEqual({
        id: lan.id,
        email: 'lan@demo.vn',
        name: 'Nguyễn Thị Lan',
        role: 'user',
        status: 'active',
        provider: 'password',
        createdAt: expect.any(String),
        lastLoginAt: expect.any(String),
        jobCount: 1,
      });
      expect(
        res.body.find((u: { email: string }) => u.email === 'g@demo.vn')
          .provider,
      ).toBe('google');
      expect(res.text).not.toMatch(/argon2|google-1/);
    });

    it('TC-08, TC-22: locking ends the sessions, blocks login and is logged', async () => {
      const { body } = await patch(`users/${lan.id}`, {
        status: 'locked',
      }).expect(200);
      expect(body).toMatchObject({ id: lan.id, status: 'locked' });
      await me(lan.cookie).expect(401);
      const [{ count }] = await db.query(
        `SELECT count(*)::int FROM sessions WHERE user_id = $1`,
        [lan.id],
      );
      expect(count).toBe(0);
      const login = () =>
        request(app.getHttpServer())
          .post('/api/auth/login')
          .send({ identifier: 'lan@demo.vn', password: PASSWORD });
      await login().expect(403);

      await patch(`users/${lan.id}`, { status: 'active' }).expect(200);
      await login().expect(200);
      expect(await audit()).toEqual([
        { action: 'user_lock', target_label: 'lan@demo.vn' },
        { action: 'user_unlock', target_label: 'lan@demo.vn' },
      ]);
      const [entry] = await db.query(
        `SELECT actor_id, target_id FROM audit_logs WHERE action = 'user_lock'`,
      );
      expect(entry).toEqual({ actor_id: admin.id, target_id: lan.id });
    });

    it('changes a role at once, both ways', async () => {
      await patch(`users/${lan.id}`, { role: 'admin' }).expect(200);
      await get('users', lan.cookie).expect(200);
      await patch(`users/${lan.id}`, { role: 'user' }).expect(200);
      await get('users', lan.cookie).expect(403);
      expect((await audit()).slice(0, 2)).toEqual([
        { action: 'user_role', target_label: 'lan@demo.vn → Admin' },
        { action: 'user_role', target_label: 'lan@demo.vn → User' },
      ]);
    });

    it('does not log a change that changes nothing', async () => {
      await patch(`users/${lan.id}`, { status: 'active' }).expect(200);
      expect(await audit()).toEqual([]);
    });

    it.each([
      [{}, 'Chưa có thay đổi nào.'],
      [{ status: 'deleted' }, 'Trạng thái không hợp lệ.'],
      [{ role: 'root' }, 'Vai trò không hợp lệ.'],
      [{ email: 'x@demo.vn' }, 'Chưa có thay đổi nào.'],
    ])('rejects %o', async (body, message) => {
      const res = await patch(`users/${lan.id}`, body).expect(400);
      expect(res.body.message).toBe(message);
    });

    it('stops admins from changing themselves', async () => {
      await patch(`users/${admin.id}`, { status: 'locked' }).expect(400);
      await patch(`users/${admin.id.toUpperCase()}`, { role: 'user' }).expect(
        400,
      );
      await get('users').expect(200);
    });

    it('never leaves a locked admin', async () => {
      await patch(`users/${lan.id}`, { status: 'locked' }).expect(200);
      await patch(`users/${lan.id}`, { role: 'admin' }).expect(400);
      await patch(`users/${lan.id}`, {
        role: 'admin',
        status: 'active',
      }).expect(200);
      await patch(`users/${lan.id}`, { status: 'locked' }).expect(400);
    });

    it('keeps one admin when two demote each other at the same time', async () => {
      await patch(`users/${lan.id}`, { role: 'admin' }).expect(200);
      const results = await Promise.all([
        patch(`users/${lan.id}`, { role: 'user' }),
        patch(`users/${admin.id}`, { role: 'user' }, lan.cookie),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 403]);
    });

    it('answers 404 for an unknown account', async () => {
      await patch(`users/${UNKNOWN_ID}`, { status: 'locked' }).expect(404);
      await patch('users/abc', { status: 'locked' }).expect(404);
    });
  });

  describe('GET /admin/files', () => {
    it('TC-20: shows metadata only', async () => {
      const older = await addJob(duc.id, {
        createdAt: `now() - interval '1 day'`,
        status: 'running',
        names: [],
      });
      const id = await addJob(lan.id, { names: ['b.xlsx', 'a.csv'] });
      const res = await get('files').expect(200);
      expect(res.body).toEqual([
        {
          id,
          createdAt: expect.any(String),
          user: { id: lan.id, name: 'Nguyễn Thị Lan', email: 'lan@demo.vn' },
          files: ['b.xlsx', 'a.csv'],
          sizeBytes: 6_000_000_000,
          rawRows: 100,
          cleanRows: 90,
          exportedFormats: ['xlsx'],
          status: 'done',
        },
        expect.objectContaining({
          id: older,
          files: [],
          sizeBytes: 0,
          rawRows: null,
          cleanRows: null,
        }),
      ]);
      expect(res.text).not.toMatch(/123456789|secret-key|revenue/);
    });
  });

  describe('tickets', () => {
    it('lists tickets of every user with their messages', async () => {
      const ticket = await addTicket(lan.id, 'Lỗi đọc file');
      const { body } = await get('tickets').expect(200);
      expect(body).toEqual([
        {
          id: ticket.id,
          number: ticket.number,
          type: 'file',
          title: 'Lỗi đọc file',
          status: 'new',
          context: '',
          hasAttachment: false,
          hasUnreadReply: false,
          createdAt: expect.stringMatching(/Z$/),
          user: { name: 'Nguyễn Thị Lan', email: 'lan@demo.vn' },
          messages: [
            {
              author: 'Nguyễn Thị Lan',
              fromAdmin: false,
              body: 'Không đọc được file.',
              createdAt: expect.stringMatching(/^\d{4}-.*T.*Z$/),
            },
          ],
        },
      ]);
    });

    it('TC-21: a reply reaches the user, starts the ticket and is logged', async () => {
      const { id, number } = await addTicket(lan.id, 'Lỗi');
      const first = await patch(`tickets/${id}`, {
        reply: '  Đang kiểm tra.\nCảm ơn bạn. ',
      }).expect(200);
      expect(first.body).toMatchObject({
        status: 'in_progress',
        hasUnreadReply: true,
      });
      expect(first.body.messages.at(-1)).toMatchObject({
        author: 'Ngô Quang Minh',
        fromAdmin: true,
        body: 'Đang kiểm tra.\nCảm ơn bạn.',
      });

      const second = await patch(`tickets/${id}`, {
        reply: 'Đã sửa.',
        status: 'resolved',
      }).expect(200);
      expect(second.body.status).toBe('resolved');
      expect(second.body.messages).toHaveLength(3);
      expect(await audit()).toEqual([
        { action: 'ticket_reply', target_label: `T${number}` },
        { action: 'ticket_status', target_label: `T${number} → Đang xử lý` },
        { action: 'ticket_reply', target_label: `T${number}` },
        { action: 'ticket_status', target_label: `T${number} → Đã giải quyết` },
      ]);
    });

    it('changes only the status without marking a new reply', async () => {
      const { id } = await addTicket(lan.id, 'Lỗi');
      const { body } = await patch(`tickets/${id}`, {
        status: 'resolved',
      }).expect(200);
      expect(body).toMatchObject({ status: 'resolved', hasUnreadReply: false });
      expect(body.messages).toHaveLength(1);
    });

    it.each([
      [{}, 'Chưa có thay đổi nào.'],
      [{ reply: '   ' }, 'Nhập nội dung phản hồi.'],
      [{ reply: 'x'.repeat(5001) }, 'Phản hồi tối đa 5000 ký tự.'],
      [{ reply: 'a\0b' }, 'Phản hồi không hợp lệ.'],
      [{ status: 'closed' }, 'Trạng thái không hợp lệ.'],
    ])('rejects %o', async (body, message) => {
      const { id } = await addTicket(lan.id, 'Lỗi');
      const res = await patch(`tickets/${id}`, body).expect(400);
      expect(res.body.message).toBe(message);
    });

    it('answers 404 for an unknown ticket', async () => {
      await patch(`tickets/${UNKNOWN_ID}`, { status: 'new' }).expect(404);
    });
  });

  describe('GET /admin/audit-logs', () => {
    it('shows who did what, newest first, 200 at most', async () => {
      await patch(`users/${lan.id}`, { status: 'locked' }).expect(200);
      const { body } = await get('audit-logs').expect(200);
      expect(body[0]).toEqual({
        id: expect.any(String),
        createdAt: expect.any(String),
        actor: 'Ngô Quang Minh',
        action: 'user_lock',
        target: 'lan@demo.vn',
      });
      await db.query(
        `INSERT INTO audit_logs (action) SELECT 'access_denied' FROM generate_series(1, 250)`,
      );
      const { body: capped } = await get('audit-logs').expect(200);
      expect(capped).toHaveLength(200);
      expect(capped[0].actor).toBeNull();
    });
  });
});
