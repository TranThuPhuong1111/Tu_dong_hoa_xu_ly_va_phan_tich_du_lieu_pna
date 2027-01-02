import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { storageDir } from '../src/storage/storage.service.js';
import { register, startApp, UNKNOWN_ID, type TestUser } from './helpers.js';

const PNG = Buffer.from('89504e470d0a1a0a0000', 'hex');
const JPEG = Buffer.from('ffd8ffe000104a46', 'hex');
const WEBP = Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1');

describe('tickets', () => {
  let app: NestExpressApplication;
  let db: DataSource;
  let lan: TestUser;
  let duc: TestUser;
  let admin: TestUser;

  const get = (path: string, cookie = lan.cookie) =>
    request(app.getHttpServer()).get(`/api/${path}`).set('Cookie', cookie);
  const post = (path: string, cookie = lan.cookie) =>
    request(app.getHttpServer()).post(`/api/${path}`).set('Cookie', cookie);
  const create = (changes: Record<string, string> = {}, image?: Buffer) => {
    const req = post('tickets').field({
      type: 'file',
      title: ' Không đọc được file ',
      body: 'Sheet thứ 3 không thấy.',
      ...changes,
    });
    return image ? req.attach('attachment', image, 'anh.png') : req;
  };
  const images = (): string[] => {
    const folder = join(storageDir(), 'tickets', lan.id);
    return existsSync(folder) ? readdirSync(folder) : [];
  };

  beforeAll(async () => {
    app = await startApp();
    db = app.get(DataSource);
  });
  afterAll(() => app.close());
  beforeEach(async () => {
    await db.query('TRUNCATE users, audit_logs, rate_limits CASCADE');
    lan = await register(app, 'Lan');
    duc = await register(app, 'Duc');
    admin = await register(app, 'Minh');
    await db.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [admin.id]);
  });

  it('TC-18: creates a ticket with an image', async () => {
    const { body } = await create({ context: 'Bước 1 · Edge 131' }, PNG).expect(
      201,
    );
    expect(body).toEqual({
      id: expect.any(String),
      number: expect.any(Number),
      type: 'file',
      title: 'Không đọc được file',
      status: 'new',
      context: 'Bước 1 · Edge 131',
      hasAttachment: true,
      hasUnreadReply: false,
      createdAt: expect.stringMatching(/Z$/),
      messages: [
        {
          author: 'Lan',
          fromAdmin: false,
          body: 'Sheet thứ 3 không thấy.',
          createdAt: expect.stringMatching(/Z$/),
        },
      ],
    });
    expect((await get('tickets').expect(200)).body).toEqual([body]);
    const log = await db.query(
      `SELECT target_label FROM audit_logs WHERE action = 'ticket_create'`,
    );
    expect(log).toEqual([{ target_label: `T${body.number}` }]);
  });

  it('refuses incomplete tickets', async () => {
    const refusals: [Record<string, string>, string][] = [
      [{ title: '  ' }, 'Nhập tiêu đề.'],
      [{ title: 'x'.repeat(121) }, 'Tiêu đề tối đa 120 ký tự.'],
      [{ body: '' }, 'Nhập mô tả.'],
      [{ body: 'x'.repeat(5001) }, 'Mô tả tối đa 5000 ký tự.'],
      [{ type: 'spam' }, 'Loại báo lỗi không hợp lệ.'],
    ];
    for (const [changes, message] of refusals) {
      const res = await create(changes).expect(400);
      expect(res.body.message).toBe(message);
    }
    await post('tickets', '').expect(401);
    expect((await get('tickets')).body).toEqual([]);
  });

  it('refuses attachments that are not images, or too large', async () => {
    for (const content of ['<svg onload="alert(1)"/>', 'MZ']) {
      const res = await create({}, Buffer.from(content)).expect(415);
      expect(res.body.message).toBe('Chỉ nhận ảnh PNG, JPEG hoặc WebP.');
    }
    const large = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    const res = await create({}, large).expect(413);
    expect(res.body.message).toBe('Ảnh vượt quá 5 MB.');
    expect(images()).toEqual([]);
  });

  it.each([
    ['image/png', PNG],
    ['image/jpeg', JPEG],
    ['image/webp', WEBP],
  ])('shows an %s to its owner and to admins only', async (type, image) => {
    const { body } = await create({}, image).expect(201);
    const path = `tickets/${body.id}/attachment`;
    for (const cookie of [lan.cookie, admin.cookie]) {
      const res = await get(path, cookie).expect(200);
      expect(res.headers['content-type']).toBe(type);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.body).toEqual(image);
    }
    await get(path, duc.cookie).expect(404);
    await get(path, '').expect(401);
  });

  it('answers 404 when there is no image', async () => {
    const { body } = await create().expect(201);
    expect(body).toMatchObject({ hasAttachment: false, context: '' });
    await get(`tickets/${body.id}/attachment`).expect(404);
    await get(`tickets/${UNKNOWN_ID}/attachment`).expect(404);
  });

  it('TC-21: shows a reply until its owner has seen it', async () => {
    const { body } = await create().expect(201);
    await request(app.getHttpServer())
      .patch(`/api/admin/tickets/${body.id}`)
      .set('Cookie', admin.cookie)
      .send({ reply: 'Mình đang kiểm tra.' })
      .expect(200);
    const [ticket] = (await get('tickets')).body;
    expect(ticket).toMatchObject({
      status: 'in_progress',
      hasUnreadReply: true,
      messages: [
        { fromAdmin: false },
        { author: 'Minh', fromAdmin: true, body: 'Mình đang kiểm tra.' },
      ],
    });

    await post(`tickets/${body.id}/seen`, duc.cookie).expect(404);
    expect((await get('tickets')).body[0].hasUnreadReply).toBe(true);
    await post(`tickets/${body.id}/seen`).expect(204);
    expect((await get('tickets')).body[0].hasUnreadReply).toBe(false);
  });

  it('TC-13: lists nothing of someone else', async () => {
    await create().expect(201);
    expect((await get('tickets', duc.cookie).expect(200)).body).toEqual([]);
    await get('tickets', '').expect(401);
  });
});
