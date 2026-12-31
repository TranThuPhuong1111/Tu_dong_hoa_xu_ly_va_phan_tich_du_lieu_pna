import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { RetentionService } from '../src/storage/retention.service.js';
import { storageDir } from '../src/storage/storage.service.js';
import {
  FakePipeline,
  register,
  startApp,
  UNKNOWN_ID,
  type TestUser,
} from './helpers.js';

const MAX_BYTES = 20 * 1024 * 1024;

describe('files', () => {
  const pipeline = new FakePipeline();
  let app: NestExpressApplication;
  let db: DataSource;
  let lan: TestUser;
  let duc: TestUser;

  const upload = (
    content: Buffer | string = 'a;b',
    name = 'a.csv',
    cookie = lan.cookie,
  ) =>
    request(app.getHttpServer())
      .post('/api/files')
      .set('Cookie', cookie)
      .attach('file', Buffer.from(content), name);
  const remove = (id: string, cookie = lan.cookie) =>
    request(app.getHttpServer())
      .delete(`/api/files/${id}`)
      .set('Cookie', cookie);
  const stored = (): { id: string; storage_key: string; deleted_at: Date }[] =>
    db.query(`SELECT * FROM files ORDER BY created_at`) as never;
  const onDisk = (folder: string): string[] =>
    existsSync(join(storageDir(), folder))
      ? readdirSync(join(storageDir(), folder), {
          recursive: true,
          withFileTypes: true,
        })
          .filter((entry) => entry.isFile())
          .map((entry) => entry.name)
      : [];

  beforeAll(async () => {
    await pipeline.start();
    app = await startApp();
    db = app.get(DataSource);
  });
  afterAll(async () => {
    await app.close();
    pipeline.stop();
  });
  beforeEach(async () => {
    pipeline.reset();
    rmSync(storageDir(), { recursive: true, force: true });
    mkdirSync(join(storageDir(), 'incoming'), { recursive: true });
    await db.query('TRUNCATE users, audit_logs, rate_limits CASCADE');
    lan = await register(app, 'Lan');
    duc = await register(app, 'Duc');
  });

  it('keeps an upload under a random name in a folder of its owner', async () => {
    const res = await upload('Mã đơn\nA1', 'Bán hàng tháng 1.csv').expect(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Bán hàng tháng 1.csv',
      sizeBytes: 12,
      kind: 'csv',
      format: 'UTF-8 · dấu ;',
      rows: 3,
      junkRows: 0,
      header: ['Mã đơn'],
      preview: [['A1']],
      columnMap: { order_id: 0 },
      branch: 'Hà Nội',
    });
    const [file] = await stored();
    expect(file).toMatchObject({
      id: res.body.id,
      owner_id: lan.id,
      size_bytes: '12',
      mime: 'text/csv',
      storage_key: `uploads/${lan.id}/${res.body.id}`,
    });
    expect(readFileSync(join(storageDir(), file.storage_key), 'utf8')).toBe(
      'Mã đơn\nA1',
    );
    expect(onDisk('incoming')).toEqual([]);
  });

  it('TC-12: takes 20 MB and refuses one byte more', async () => {
    await upload(Buffer.alloc(MAX_BYTES, 'a')).expect(201);
    await upload(Buffer.alloc(MAX_BYTES + 1, 'a')).expect(413, {
      statusCode: 413,
      message: 'File vượt quá 20 MB.',
      error: 'Payload Too Large',
    });
    expect(await stored()).toHaveLength(1);
    expect(onDisk('incoming')).toEqual([]);
  });

  it('TC-11: keeps nothing of a file the pipeline refuses', async () => {
    const message = 'Nội dung file không đúng định dạng .csv.';
    pipeline.handlers['/inspect'] = () => ({ status: 415, message });
    const res = await upload('MZ').expect(415);
    expect(res.body.message).toBe(message);
    expect(await stored()).toEqual([]);
    expect([...onDisk('incoming'), ...onDisk('uploads')]).toEqual([]);
  });

  it('hides the details when the pipeline breaks', async () => {
    pipeline.handlers['/inspect'] = () => ({
      status: 500,
      detail: '/srv/x.py',
    });
    const res = await upload().expect(503);
    expect(res.body.message).toBe(
      'Không xử lý được dữ liệu. Vui lòng thử lại.',
    );
    expect(onDisk('incoming')).toEqual([]);
  });

  it('refuses uploads without a login or without a file', async () => {
    await upload('a', 'a.csv', '').expect(401);
    const res = await request(app.getHttpServer())
      .post('/api/files')
      .set('Cookie', lan.cookie)
      .expect(400);
    expect(res.body.message).toBe('Chưa chọn file.');
    expect(pipeline.calls).toEqual([]);
  });

  it('cleans up file names', async () => {
    const res = await upload('a', `../../${'x'.repeat(300)}.csv`);
    expect(res.status).toBe(201);
    expect(res.body.name).toMatch(/^x+\.csv$/);
    expect(res.body.name).toHaveLength(200);
  });

  it('TC-13: only the owner can delete a file', async () => {
    const { body } = await upload().expect(201);
    await remove(body.id, duc.cookie).expect(404);
    expect(onDisk('uploads')).toEqual([body.id]);

    await remove(body.id.toUpperCase()).expect(204);
    expect(onDisk('uploads')).toEqual([]);
    expect(await stored()).toEqual([]);
    await remove(body.id).expect(404);
    await remove(UNKNOWN_ID).expect(404);
    await remove('abc').expect(404);
  });

  it('keeps the name of a deleted file that a run has used', async () => {
    const { body } = await upload().expect(201);
    await db.query(
      `WITH j AS (INSERT INTO jobs (owner_id, status) VALUES ($1, 'done') RETURNING id)
       INSERT INTO job_files (job_id, file_id, position, branch, column_map)
       SELECT id, $2, 0, 'HN', '{}' FROM j`,
      [lan.id, body.id],
    );
    await remove(body.id).expect(204);
    expect(onDisk('uploads')).toEqual([]);
    expect(await stored()).toMatchObject([
      { id: body.id, deleted_at: expect.any(Date) },
    ]);
  });

  it('3.5: deletes contents after 30 days and keeps newer ones', async () => {
    const old = (await upload().expect(201)).body.id;
    const fresh = (await upload().expect(201)).body.id;
    const age = (path: string, days: number) => {
      const time = new Date(Date.now() - days * 24 * 3600 * 1000);
      utimesSync(join(storageDir(), path), time, time);
    };
    age(`uploads/${lan.id}/${old}`, 31);
    age(`uploads/${lan.id}/${fresh}`, 29);
    await db.query(
      `UPDATE files SET created_at = now() - interval '31 days' WHERE id = $1`,
      [old],
    );
    for (const key of ['results/u/old.parquet', 'tickets/u/image']) {
      mkdirSync(dirname(join(storageDir(), key)), { recursive: true });
      writeFileSync(join(storageDir(), key), 'x');
      age(key, 31);
    }
    writeFileSync(join(storageDir(), 'incoming/aborted'), 'x');
    age('incoming/aborted', 1);

    await app.get(RetentionService).deleteExpired();

    expect(onDisk('uploads')).toEqual([fresh]);
    expect(onDisk('results')).toEqual([]);
    expect(onDisk('incoming')).toEqual([]);
    expect(onDisk('tickets')).toEqual(['image']);
    const files = await stored();
    expect(files.map(({ deleted_at }) => deleted_at !== null)).toEqual([
      true,
      false,
    ]);
  });
});
