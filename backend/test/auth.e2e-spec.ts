import { Controller, Get } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/core/configure-app.js';
import { CurrentUser, Roles, type AuthUser } from '../src/auth/decorators.js';
import { clientKey } from '../src/auth/login-attempts.service.js';
import { MailService, type Mail } from '../src/core/mail.service.js';

/** Stands in for the routes that later phases add. */
@Controller('probe')
class ProbeController {
  @Get()
  mine(@CurrentUser() user: AuthUser) {
    return user;
  }

  @Roles('admin')
  @Get('admin')
  admin() {
    return { ok: true };
  }
}

const LAN = {
  name: 'Nguyễn Thị Lan',
  email: 'lan@demo.vn',
  password: 'lan-hoa-sen',
};

describe('auth', () => {
  let app: NestExpressApplication;
  let db: DataSource;
  const send = vi.fn<(mail: Mail) => Promise<void>>();

  const post = (path: string, body: object = {}, cookie = '') =>
    request(app.getHttpServer())
      .post(`/api/auth/${path}`)
      .set('Cookie', cookie)
      .send(body);
  const get = (path: string, cookie = '') =>
    request(app.getHttpServer()).get(`/api/${path}`).set('Cookie', cookie);
  const cookieOf = (res: request.Response): string =>
    (res.headers['set-cookie'] as unknown as string[])[0];
  const login = async (identifier = LAN.email, password = LAN.password) =>
    cookieOf(await post('login', { identifier, password }).expect(200)).split(
      ';',
    )[0];
  const actions = async (): Promise<string[]> =>
    (await db.query(`SELECT action FROM audit_logs ORDER BY id`)).map(
      (row: { action: string }) => row.action,
    );

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    })
      .overrideProvider(MailService)
      .useValue({ send })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    // Lets tests choose the caller's IP address with X-Forwarded-For.
    app.set('trust proxy', 1);
    await app.init();
    db = app.get(DataSource);
    await db.dropDatabase();
    await db.runMigrations();
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await db.query(
      'TRUNCATE users, audit_logs, login_attempts, rate_limits CASCADE',
    );
    send.mockReset().mockResolvedValue();
    await post('register', LAN).expect(201);
  });

  describe('POST /auth/register', () => {
    it('creates a user, logs them in and stores only an argon2 hash', async () => {
      const res = await post('register', {
        name: '  Trần Minh Đức ',
        email: ' Duc@Demo.vn ',
        password: 'lan-hoa-sen',
      }).expect(201);
      expect(res.body).toEqual({
        id: expect.any(String),
        name: 'Trần Minh Đức',
        email: 'duc@demo.vn',
        role: 'user',
      });
      await get('auth/me', cookieOf(res)).expect(200, res.body);
      const [row] = await db.query(
        `SELECT password_hash FROM users WHERE email = 'duc@demo.vn'`,
      );
      expect(row.password_hash).toMatch(/^\$argon2id\$/);
    });

    it('TC-06: rejects an email already in use, whatever its case', async () => {
      const res = await post('register', {
        ...LAN,
        email: 'LAN@demo.vn',
      }).expect(409);
      expect(res.body.message).toBe('Email đã được đăng ký.');
    });

    it('lets only one of two simultaneous registrations through', async () => {
      const body = { ...LAN, email: 'race@demo.vn' };
      const results = await Promise.all([
        post('register', body),
        post('register', body),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    });

    it('ignores a role sent by the client', async () => {
      const res = await post('register', {
        ...LAN,
        email: 'hack@demo.vn',
        role: 'admin',
      }).expect(201);
      expect(res.body.role).toBe('user');
      await get('probe/admin', cookieOf(res)).expect(403);
    });

    it.each([
      [{ name: ' ' }, 'Nhập họ tên.'],
      [{ name: undefined }, 'Nhập họ tên.'],
      [{ name: 'x'.repeat(101) }, 'Họ tên tối đa 100 ký tự.'],
      [{ name: 'a\0b' }, 'Họ tên không hợp lệ.'],
      [{ email: 'abc' }, 'Email không hợp lệ.'],
      [{ email: { $ne: 1 } }, 'Email không hợp lệ.'],
      [{ password: 'bay-ky7' }, 'Mật khẩu từ 8 đến 128 ký tự.'],
      [{ password: 'x'.repeat(129) }, 'Mật khẩu từ 8 đến 128 ký tự.'],
    ])('rejects %o', async (change, message) => {
      const res = await post('register', {
        ...LAN,
        email: 'new@demo.vn',
        ...change,
      });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe(message);
    });
  });

  describe('POST /auth/login', () => {
    it('TC-01: logs in by email or login name and answers with the role', async () => {
      const res = await post('login', {
        identifier: ' LAN@demo.vn ',
        password: LAN.password,
      }).expect(200);
      expect(res.body).toMatchObject({ email: LAN.email, role: 'user' });
      await login('lan');
      await db.query(`UPDATE users SET role = 'admin'`);
      const admin = await get('auth/me', await login()).expect(200);
      expect(admin.body.role).toBe('admin');
    });

    it('TC-02: gives the same answer for a wrong password and an unknown email', async () => {
      const wrong = await post('login', {
        identifier: LAN.email,
        password: 'sai',
      });
      const unknown = await post('login', {
        identifier: 'no@demo.vn',
        password: 'sai',
      });
      expect(wrong.status).toBe(401);
      expect(wrong.body.message).toBe('Email hoặc mật khẩu không đúng.');
      expect(unknown.status).toBe(401);
      expect(unknown.body).toEqual(wrong.body);
      expect(wrong.headers['set-cookie']).toBeUndefined();
    });

    it('refuses a login name shared by two accounts, but not their emails', async () => {
      await post('register', { ...LAN, email: 'lan@khac.vn' }).expect(201);
      await post('login', { identifier: 'lan', password: LAN.password }).expect(
        401,
      );
      await login(LAN.email);
    });

    it('refuses a password for a Google-only account', async () => {
      await db.query(
        `INSERT INTO users (email, name, google_sub) VALUES ('g@demo.vn', 'G', '1')`,
      );
      await post('login', {
        identifier: 'g@demo.vn',
        password: 'lan-hoa-sen',
      }).expect(401);
    });

    it('TC-08: tells a locked user why, but only with the right password', async () => {
      await db.query(`UPDATE users SET status = 'locked'`);
      const res = await post('login', {
        identifier: LAN.email,
        password: LAN.password,
      });
      expect(res.status).toBe(403);
      expect(res.body.message).toBe(
        'Tài khoản đã bị khóa. Liên hệ quản trị viên.',
      );
      await post('login', { identifier: LAN.email, password: 'sai' }).expect(
        401,
      );
    });

    it.each([
      [{}, 'Vui lòng nhập email.'],
      [{ identifier: 'a\0', password: 'x' }, 'Vui lòng nhập email.'],
      [{ identifier: 'lan' }, 'Vui lòng nhập mật khẩu.'],
    ])('rejects %o', async (body, message) => {
      const res = await post('login', body).expect(400);
      expect(res.body.message).toBe(message);
    });
  });

  describe('login attempts', () => {
    const STRANGER = '203.0.113.9';
    const OWNER = '198.51.100.7';
    const tryLogin = (password: string, ip: string, identifier = LAN.email) =>
      post('login', { identifier, password }).set('X-Forwarded-For', ip);
    const fail = async (times: number, ip: string, identifier?: string) => {
      for (let i = 0; i < times; i++)
        await tryLogin('sai-mat-khau', ip, identifier).expect(401);
    };

    it('TC-03: blocks after 5 wrong passwords in a row, for 15 minutes', async () => {
      await fail(5, STRANGER);
      const res = await tryLogin(LAN.password, STRANGER).expect(429);
      expect(res.body.message).toBe(
        'Bạn đã nhập sai quá 5 lần. Thử lại sau 15 phút.',
      );
      await tryLogin(LAN.password, STRANGER).expect(429);
      expect(
        (await actions()).filter((action) => action === 'login_blocked'),
      ).toHaveLength(1);

      const [{ left }] = await db.query(
        `SELECT extract(epoch FROM expires_at - now())::int AS left FROM login_attempts`,
      );
      expect(left).toBeGreaterThan(14 * 60);
      await db.query(`UPDATE login_attempts SET expires_at = now()`);
      // The count starts over, it does not block again at the first mistake.
      await fail(1, STRANGER);
      await tryLogin(LAN.password, STRANGER).expect(200);
    });

    it('lets the owner in while a stranger is blocked', async () => {
      await fail(5, STRANGER);
      await tryLogin('sai-mat-khau', STRANGER).expect(429);
      await tryLogin(LAN.password, OWNER).expect(200);
      // The owner logging in does not give the stranger more tries.
      await tryLogin('sai-mat-khau', STRANGER).expect(429);
    });

    it('does not block other accounts on the same IP', async () => {
      await post('register', { ...LAN, email: 'duc@demo.vn' }).expect(201);
      await fail(5, STRANGER);
      await tryLogin(LAN.password, STRANGER, 'duc@demo.vn').expect(200);
    });

    it('does not make the lock longer when the person keeps trying', async () => {
      await fail(5, STRANGER);
      await db.query(
        `UPDATE login_attempts SET expires_at = now() + interval '2 minutes'`,
      );
      await tryLogin(LAN.password, STRANGER).expect(429);
      const res = await tryLogin(LAN.password, STRANGER).expect(429);
      expect(res.body.message).toContain('sau 2 phút');
    });

    it('starts over after the right password', async () => {
      await fail(4, STRANGER);
      await tryLogin(LAN.password, STRANGER).expect(200);
      await fail(5, STRANGER);
    });

    it('counts the login name and the email together', async () => {
      await fail(3, STRANGER, 'lan');
      await fail(2, STRANGER, ' LAN@demo.vn ');
      await tryLogin(LAN.password, STRANGER, 'lan').expect(429);
    });

    it('treats an unknown email the same and stores nothing readable', async () => {
      await fail(5, STRANGER, 'khong-co@demo.vn');
      await tryLogin('x', STRANGER, 'khong-co@demo.vn').expect(429);
      expect(await actions()).not.toContain('login_blocked');
      expect(
        JSON.stringify(await db.query('SELECT * FROM login_attempts')),
      ).not.toContain('khong-co');
    });

    it('gives no extra tries to requests sent at the same time', async () => {
      const results = await Promise.all(
        Array.from({ length: 12 }, () => tryLogin('sai-mat-khau', STRANGER)),
      );
      expect(results.filter((res) => res.status === 401)).toHaveLength(5);
      expect(results.filter((res) => res.status === 429)).toHaveLength(7);
    });

    it('a password reset lifts the block', async () => {
      await fail(5, STRANGER);
      await post('forgot-password', { email: LAN.email }).expect(204);
      await vi.waitFor(() => expect(send).toHaveBeenCalled());
      const token = /reset=([\w-]+)/.exec(send.mock.lastCall![0].text)![1];
      await post('reset-password', { token, password: 'hoa-sen-moi' }).expect(
        204,
      );
      await tryLogin('hoa-sen-moi', STRANGER).expect(200);
    });

    it.each([
      ['203.0.113.9', '203.0.113.9'],
      ['::ffff:203.0.113.9', '203.0.113.9'],
      ['2001:db8:1:2:aaaa:bbbb:cccc:dddd', '2001:db8:1:2::/64'],
      ['2001:0DB8:1:2::1', '2001:db8:1:2::/64'],
      ['2001:db8::1', '2001:db8:0:0::/64'],
      ['::1', '0:0:0:0::/64'],
      ['', ''],
    ])('counts the address "%s" as "%s"', (ip, key) =>
      expect(clientKey(ip)).toBe(key),
    );
  });

  describe('password reset', () => {
    const NEW_PASSWORD = 'hoa-sen-moi';
    const BAD_LINK = 'Link đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.';
    const mailCount = (count: number) =>
      vi.waitFor(() => expect(send).toHaveBeenCalledTimes(count));
    const requestToken = async (): Promise<string> => {
      const count = send.mock.calls.length + 1;
      await post('forgot-password', { email: LAN.email }).expect(204);
      await mailCount(count);
      return /\/\?reset=([\w-]+)/.exec(send.mock.lastCall![0].text)![1];
    };
    const allowAnotherLink = () =>
      db.query(
        `UPDATE password_reset_tokens SET created_at = now() - interval '61 seconds'`,
      );

    it('TC-04: the emailed link sets a new password and ends old sessions', async () => {
      const cookie = await login();
      const token = await requestToken();
      expect(send.mock.lastCall![0].to).toBe(LAN.email);
      const rows = await db.query(
        `SELECT 1 FROM password_reset_tokens WHERE token_hash = $1`,
        [token],
      );
      expect(rows).toEqual([]);

      await post('reset-password', { token, password: NEW_PASSWORD }).expect(
        204,
      );
      await get('auth/me', cookie).expect(401);
      await post('login', {
        identifier: LAN.email,
        password: LAN.password,
      }).expect(401);
      await login(LAN.email, NEW_PASSWORD);
      expect(await actions()).toContain('password_reset');
    });

    it('TC-05: refuses a link that was used, has expired or never existed', async () => {
      const token = await requestToken();
      await db.query(
        `UPDATE password_reset_tokens SET expires_at = now() - interval '1 second'`,
      );
      const refuse = async (value: unknown) => {
        const res = await post('reset-password', {
          token: value,
          password: NEW_PASSWORD,
        }).expect(400);
        expect(res.body.message).toBe(BAD_LINK);
      };
      await refuse(token);
      await db.query(
        `UPDATE password_reset_tokens SET expires_at = now() + interval '1 minute'`,
      );
      await post('reset-password', { token, password: NEW_PASSWORD }).expect(
        204,
      );
      await refuse(token);
      await refuse('khong-co');
      await refuse(undefined);
      await login(LAN.email, NEW_PASSWORD);
    });

    it('lets a link work once, even when used twice at the same time', async () => {
      const token = await requestToken();
      const results = await Promise.all([
        post('reset-password', { token, password: 'matkhau-a' }),
        post('reset-password', { token, password: 'matkhau-b' }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([204, 400]);
    });

    it('cancels the other links once one is used', async () => {
      const first = await requestToken();
      await allowAnotherLink();
      const second = await requestToken();
      await post('reset-password', {
        token: second,
        password: NEW_PASSWORD,
      }).expect(204);
      await post('reset-password', {
        token: first,
        password: 'matkhau-x',
      }).expect(400);
    });

    it('answers alike for unknown and locked accounts, but sends them nothing', async () => {
      await post('register', { ...LAN, email: 'khoa@demo.vn' }).expect(201);
      await db.query(
        `UPDATE users SET status = 'locked' WHERE email = 'khoa@demo.vn'`,
      );
      await post('forgot-password', { email: 'no@demo.vn' }).expect(204);
      await post('forgot-password', { email: 'khoa@demo.vn' }).expect(204);
      await requestToken();
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.lastCall![0].to).toBe(LAN.email);
    });

    it('sends one link a minute, unless sending failed', async () => {
      send.mockRejectedValueOnce(new Error('SMTP down'));
      await post('forgot-password', { email: LAN.email }).expect(204);
      await vi.waitFor(async () => {
        expect(send).toHaveBeenCalledTimes(1);
        expect(await db.query(`SELECT 1 FROM password_reset_tokens`)).toEqual(
          [],
        );
      });
      await requestToken();

      await post('forgot-password', { email: LAN.email }).expect(204);
      await post('register', { ...LAN, email: 'duc@demo.vn' }).expect(201);
      await post('forgot-password', { email: ' DUC@demo.vn ' }).expect(204);
      await mailCount(3);
      expect(send.mock.lastCall![0].to).toBe('duc@demo.vn');
    });

    it('rejects a malformed email and a weak password', async () => {
      const email = await post('forgot-password', { email: 'abc' }).expect(400);
      expect(email.body.message).toBe('Email không hợp lệ.');
      const token = await requestToken();
      const weak = await post('reset-password', {
        token,
        password: 'bay-ky7',
      }).expect(400);
      expect(weak.body.message).toBe('Mật khẩu từ 8 đến 128 ký tự.');
      // The link survives a typo.
      await post('reset-password', { token, password: NEW_PASSWORD }).expect(
        204,
      );
    });
  });

  describe('requests per IP', () => {
    const from = (ip: string, path: string, body: object) =>
      post(path, body).set('X-Forwarded-For', ip);
    const setHits = (hits: number) =>
      db.query('UPDATE rate_limits SET hits = $1', [hits]);

    it('limits registrations, whether they succeed or not', async () => {
      const taken = { ...LAN };
      await from('203.0.113.9', 'register', taken).expect(409);
      await db.query(`DELETE FROM rate_limits WHERE ip <> '203.0.113.9'`);
      await setHits(19);
      const user = { ...LAN, email: 'duc@demo.vn' };
      await from('203.0.113.9', 'register', user).expect(201);
      const res = await from('203.0.113.9', 'register', {
        ...LAN,
        email: 'mai@demo.vn',
      }).expect(429);
      expect(res.body.message).toBe(
        'Bạn đã thử quá nhiều lần. Thử lại sau 60 phút.',
      );
      await from('198.51.100.7', 'register', {
        ...LAN,
        email: 'mai@demo.vn',
      }).expect(201);
    });

    it('limits password reset mails and starts over after an hour', async () => {
      const forgot = (email: string) =>
        from('203.0.113.9', 'forgot-password', { email });
      const results = [];
      for (let i = 0; i < 11; i++)
        results.push((await forgot(`user${i}@demo.vn`)).status);
      expect(results).toEqual([...Array(10).fill(204), 429]);
      // The same answer for an account that exists, and no mail.
      await forgot(LAN.email).expect(429);
      expect(send).not.toHaveBeenCalled();

      await db.query('UPDATE rate_limits SET expires_at = now()');
      await forgot(LAN.email).expect(204);
      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    });
  });

  describe('password policy', () => {
    const register = (password: string) =>
      post('register', { name: 'Đức', email: 'hoangduc@demo.vn', password });

    it.each([
      '12345678',
      'MatKhau123',
      'aaaaaaaa',
      'hoangduc',
      'hoangduc@demo.vn',
    ])('refuses "%s"', async (password) => {
      const res = await register(password).expect(400);
      expect(res.body.message).toBe(
        'Mật khẩu quá dễ đoán. Hãy chọn mật khẩu khác.',
      );
    });

    it('accepts 8 characters that are hard to guess', () =>
      register('tim-7cay').expect(201));

    it('applies to a password reset, without using up the link', async () => {
      await post('forgot-password', { email: LAN.email }).expect(204);
      await vi.waitFor(() => expect(send).toHaveBeenCalled());
      const token = /reset=([\w-]+)/.exec(send.mock.lastCall![0].text)![1];
      const cookie = await login();
      await post('reset-password', { token, password: 'lan@demo.vn' }).expect(
        400,
      );
      await get('auth/me', cookie).expect(200);
      await post('reset-password', { token, password: 'tim-7-cay' }).expect(
        204,
      );
    });
  });

  describe('requests from other websites', () => {
    const loginFrom = (headers: Record<string, string>) =>
      post('login', { identifier: LAN.email, password: LAN.password }).set(
        headers,
      );

    it('refuses a login form on another website', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .type('form')
        .set('Sec-Fetch-Site', 'cross-site')
        .send({ identifier: LAN.email, password: LAN.password })
        .expect(403);
      expect(res.body.message).toBe(
        'Yêu cầu bị từ chối vì được gửi từ một trang web khác.',
      );
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('refuses subdomains, and other origins in browsers without Sec-Fetch-Site', async () => {
      await loginFrom({ 'Sec-Fetch-Site': 'same-site' }).expect(403);
      await loginFrom({ Origin: 'https://evil.example' }).expect(403);
      await loginFrom({ Origin: 'null' }).expect(403);
    });

    it('refuses to act on a session from another website', async () => {
      const cookie = await login();
      await post('logout', {}, cookie)
        .set('Sec-Fetch-Site', 'cross-site')
        .expect(403);
      await get('auth/me', cookie).expect(200);
    });

    it('accepts its own pages, and lets links from elsewhere open it', async () => {
      await loginFrom({ 'Sec-Fetch-Site': 'same-origin' }).expect(200);
      await loginFrom({ Origin: 'http://a.vn:81', Host: 'a.vn:81' }).expect(
        200,
      );
      await loginFrom({ Origin: 'https://web.demo.vn' }).expect(200);
      await get('auth/me', await login())
        .set('Sec-Fetch-Site', 'cross-site')
        .expect(200);
    });
  });

  describe('session', () => {
    it('uses an HttpOnly, SameSite cookie that lasts only when asked to', async () => {
      const body = { identifier: LAN.email, password: LAN.password };
      const short = cookieOf(await post('login', body));
      expect(short).toContain('HttpOnly');
      expect(short).toContain('SameSite=Lax');
      expect(short).toContain('Secure');
      expect(short).not.toContain('Expires');
      const long = cookieOf(await post('login', { ...body, remember: true }));
      const days =
        (Date.parse(/Expires=([^;]+)/.exec(long)![1]) - Date.now()) / 864e5;
      expect(days).toBeCloseTo(30, 1);
    });

    it('never stores the token itself', async () => {
      const token = (await login()).split('=')[1];
      const rows = await db.query(
        `SELECT 1 FROM sessions WHERE token_hash = $1`,
        [token],
      );
      expect(rows).toEqual([]);
    });

    it('ends on logout, even if the old cookie is replayed', async () => {
      const cookie = await login();
      await post('logout', {}, cookie).expect(204);
      await get('auth/me', cookie).expect(401);
      await post('logout', {}, cookie).expect(204);
      expect(await actions()).toEqual(['register', 'login', 'login', 'logout']);
    });

    it('ends when it expires, and as soon as the account is locked', async () => {
      const cookie = await login();
      await db.query(`UPDATE users SET status = 'locked'`);
      await get('auth/me', cookie).expect(401);
      await db.query(`UPDATE users SET status = 'active'`);
      await get('auth/me', cookie).expect(200);
      await db.query(
        `UPDATE sessions SET expires_at = now() - interval '1 second'`,
      );
      await get('auth/me', cookie).expect(401);
    });
  });

  describe('access control', () => {
    it('requires a login on every route without @Public()', async () => {
      const res = await get('probe').expect(401);
      expect(res.body.message).toBe('Vui lòng đăng nhập.');
      await get('probe', 'sid=forged').expect(401);
      await get('health').expect(200);
    });

    it('passes the current user to the handler, without the password hash', async () => {
      const res = await get('probe', await login()).expect(200);
      expect(Object.keys(res.body).sort()).toEqual([
        'email',
        'id',
        'name',
        'role',
      ]);
    });

    it('TC-07: refuses an admin route to a user and records it', async () => {
      const res = await get('probe/admin', await login()).expect(403);
      expect(res.body.message).toBe(
        'Bạn không có quyền thực hiện thao tác này.',
      );
      const [row] = await db.query(
        `SELECT u.email, a.target_label FROM audit_logs a JOIN users u ON u.id = a.actor_id
         WHERE a.action = 'access_denied'`,
      );
      expect(row).toEqual({
        email: LAN.email,
        target_label: 'GET /api/probe/admin',
      });
    });

    it('lets an admin through', async () => {
      await db.query(`UPDATE users SET role = 'admin'`);
      await get('probe/admin', await login()).expect(200, { ok: true });
    });
  });
});
