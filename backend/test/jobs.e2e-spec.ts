import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { storageDir } from '../src/storage/storage.service.js';
import {
  FakePipeline,
  register,
  startApp,
  UNKNOWN_ID,
  type TestUser,
} from './helpers.js';

const RULES = {
  vmap: true,
  missing: true,
  fill: true,
  nonpos: true,
  dedupe: true,
  outlier: true,
};
const COLUMN_MAP = {
  order_id: 0,
  date: 1,
  product: 2,
  quantity: 3,
  unit_price: 4,
};

describe('jobs', () => {
  const pipeline = new FakePipeline();
  let app: NestExpressApplication;
  let db: DataSource;
  let lan: TestUser;
  let duc: TestUser;

  const call = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    cookie = lan.cookie,
  ) =>
    request(app.getHttpServer())[method](`/api/${path}`).set('Cookie', cookie);
  const upload = async (name = 'a.csv', cookie = lan.cookie): Promise<string> =>
    (await call('post', 'files', cookie).attach('file', Buffer.from('x'), name))
      .body.id;
  const create = (fileIds: string[], cookie = lan.cookie) =>
    call('post', 'jobs', cookie).send({
      files: fileIds.map((fileId) => ({
        fileId,
        branch: 'Hà Nội',
        columnMap: COLUMN_MAP,
      })),
      rules: RULES,
    });
  const finish = async (id: string): Promise<any> => {
    for (let i = 0; i < 200; i++) {
      const [job] = await db.query(`SELECT * FROM jobs WHERE id = $1`, [id]);
      if (job.status === 'done' || job.status === 'error') return job;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('The job did not finish.');
  };
  const finishedJob = async (names = ['a.csv']): Promise<string> => {
    const files: string[] = [];
    for (const name of names) files.push(await upload(name));
    const { id } = (await create(files).expect(202)).body;
    expect((await finish(id)).status).toBe('done');
    return id;
  };
  const resultFile = (id: string): string =>
    join(storageDir(), 'results', lan.id, `${id}.parquet`);
  const audit = (): Promise<object[]> =>
    db.query(
      `SELECT action, target_label FROM audit_logs WHERE action LIKE 'job_%' ORDER BY id`,
    );
  /** Lets a test decide when the pipeline answers /clean. */
  const holdPipeline = (): (() => void) => {
    const clean = pipeline.handlers['/clean'];
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    pipeline.handlers['/clean'] = async (body) => {
      await gate;
      return clean(body);
    };
    return release;
  };

  beforeAll(async () => {
    await pipeline.start();
    app = await startApp();
    db = app.get(DataSource);
  });
  afterAll(async () => {
    await app.close();
    pipeline.stop();
    rmSync(storageDir(), { recursive: true, force: true });
  });
  beforeEach(async () => {
    pipeline.reset();
    await db.query('TRUNCATE users, audit_logs, rate_limits CASCADE');
    lan = await register(app, 'Lan');
    duc = await register(app, 'Duc');
  });

  describe('POST /jobs', () => {
    it('cleans the files in the background', async () => {
      const files = [await upload('b.csv'), await upload('a.csv')];
      const res = await create(files).expect(202);
      expect(res.body).toEqual({ id: expect.any(String), status: 'queued' });
      const { id } = res.body;
      await finish(id);

      expect(pipeline.callsTo('/clean')).toEqual([
        {
          files: ['b.csv', 'a.csv'].map((name, i) => ({
            key: `uploads/${lan.id}/${files[i]}`,
            name,
            branch: 'Hà Nội',
            columnMap: COLUMN_MAP,
          })),
          rules: RULES,
          output: `results/${lan.id}/${id}.parquet`,
        },
      ]);
      const job = await call('get', `jobs/${id}`).expect(200);
      expect(job.body).toEqual({
        id,
        status: 'done',
        errorMessage: null,
        createdAt: expect.stringMatching(/Z$/),
        files: [
          { id: files[0], name: 'b.csv', branch: 'Hà Nội' },
          { id: files[1], name: 'a.csv', branch: 'Hà Nội' },
        ],
        rules: RULES,
        rawRows: 3,
        cleanRows: 2,
        ruleCounts: { trim: 1 },
        diffs: [
          {
            column: 'date',
            before: '1/2/26',
            after: '01/02/2026',
            file: 'a.csv',
          },
        ],
      });
      expect(await audit()).toEqual([
        { action: 'job_create', target_label: 'b.csv, a.csv' },
      ]);
    });

    it('TC-13: refuses files of someone else, deleted files and unknown ones', async () => {
      const mine = await upload();
      const theirs = await upload('secret.csv', duc.cookie);
      const deleted = await upload();
      await call('delete', `files/${deleted}`).expect(204);
      for (const id of [theirs, deleted, UNKNOWN_ID]) {
        const res = await create([mine, id]).expect(404);
        expect(res.body.message).toBe(
          'Không tìm thấy file. Hãy tải file lên lại.',
        );
      }
      expect(await audit()).toEqual([]);
      expect(pipeline.callsTo('/clean')).toEqual([]);
    });

    it('refuses a request that makes no sense', async () => {
      const fileId = await upload();
      const file = { fileId, branch: 'HN', columnMap: COLUMN_MAP };
      const { quantity: _, ...incomplete } = COLUMN_MAP;
      const bad: object[] = [
        {},
        { files: [], rules: RULES },
        { files: [file, file], rules: RULES },
        { files: [file] },
        { files: [file], rules: { ...RULES, fill: 'yes' } },
        { files: [file], rules: [] },
        { files: [{ ...file, fileId: '1' }], rules: RULES },
        { files: [{ ...file, branch: ' ' }], rules: RULES },
        { files: [{ ...file, columnMap: incomplete }], rules: RULES },
        ...[-1, 1.5, '0', 200].map((order_id) => ({
          files: [{ ...file, columnMap: { ...COLUMN_MAP, order_id } }],
          rules: RULES,
        })),
        {
          files: [{ ...file, columnMap: { ...COLUMN_MAP, secret: 1 } }],
          rules: RULES,
        },
      ];
      for (const body of bad) {
        const res = await call('post', 'jobs').send(body);
        expect([res.status, body]).toEqual([400, body]);
      }
      await create([fileId], '').expect(401);
    });

    it('explains why a run failed', async () => {
      const message = 'Các file cộng lại có quá nhiều dòng.';
      pipeline.handlers['/clean'] = () => ({ status: 413, message });
      const { id } = (await create([await upload()]).expect(202)).body;
      await finish(id);
      const { body } = await call('get', `jobs/${id}`).expect(200);
      expect(body).toMatchObject({
        status: 'error',
        errorMessage: message,
        rawRows: null,
        ruleCounts: null,
        diffs: [],
      });
    });

    it('does not show internal errors', async () => {
      pipeline.handlers['/clean'] = () => ({ status: 500, detail: 'line 12' });
      const { id } = (await create([await upload()]).expect(202)).body;
      expect((await finish(id)).error_message).toBe(
        'Không xử lý được dữ liệu. Vui lòng thử lại.',
      );
    });

    it('lets one person wait for five runs at most', async () => {
      const file = await upload();
      const release = holdPipeline();
      const answers = await Promise.all(
        Array.from({ length: 7 }, () => create([file])),
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([
        202, 202, 202, 202, 202, 429, 429,
      ]);
      const running = await db.query(
        `SELECT count(*)::int AS n FROM jobs WHERE status = 'running'`,
      );
      expect(running[0].n).toBeLessThanOrEqual(2);
      release();
      for (const { body } of answers.slice(0, 7)) {
        if (body.id) await finish(body.id);
      }
      await create([file]).expect(202);
    });

    it('resumes runs that a restart interrupted', async () => {
      const id = await finishedJob();
      await db.query(`UPDATE jobs SET status = 'running' WHERE id = $1`, [id]);
      const second = await startApp();
      try {
        expect((await finish(id)).status).toBe('done');
      } finally {
        await second.close();
      }
    });
  });

  describe('PATCH /jobs/:id', () => {
    it('runs again with other rules and leaves "done" at once', async () => {
      const id = await finishedJob();
      const release = holdPipeline();
      const rules = { ...RULES, fill: false };
      await call('patch', `jobs/${id}`)
        .send({ rules })
        .expect(202, { id, status: 'queued' });
      const { body } = await call('get', `jobs/${id}`).expect(200);
      expect(body.status).not.toBe('done');
      expect(body).toMatchObject({ rules, rawRows: null });

      for (const path of ['rows', 'analysis', 'export?format=csv']) {
        await call('get', `jobs/${id}/${path}`).expect(409);
      }
      await call('patch', `jobs/${id}`).send({ rules }).expect(409);
      release();
      await finish(id);
      expect(pipeline.callsTo('/clean').at(-1).rules).toEqual(rules);
    });

    it('TC-13: refuses the job of someone else', async () => {
      const id = await finishedJob();
      await call('patch', `jobs/${id}`, duc.cookie)
        .send({ rules: RULES })
        .expect(404);
      await call('patch', `jobs/${id}`).send({}).expect(400);
    });

    it('keeps the old result when the files are gone', async () => {
      const id = await finishedJob();
      const { body } = await call('get', `jobs/${id}`);
      await call('delete', `files/${body.files[0].id}`).expect(204);
      await call('patch', `jobs/${id}`).send({ rules: RULES }).expect(410);
      await call('get', `jobs/${id}/analysis`).expect(200);
    });
  });

  describe('reading a job', () => {
    it('passes searches and filters on', async () => {
      const id = await finishedJob();
      const key = `results/${lan.id}/${id}.parquet`;
      await call('get', `jobs/${id.toUpperCase()}/rows?q=sạc&limit=5`).expect(
        200,
      );
      await call('get', `jobs/${id}/rows`).expect(200);
      expect(pipeline.callsTo('/rows')).toEqual([
        { key, q: 'sạc', limit: 5 },
        { key, q: '', limit: 60 },
      ]);
      await call('get', `jobs/${id}/analysis?from=2026-10&branch=TP.HCM`)
        .expect(200)
        .expect({ rows: 2 });
      expect(pipeline.callsTo('/analysis')).toEqual([
        {
          key,
          filters: {
            from: '2026-10',
            branch: 'TP.HCM',
            category: '',
            channel: '',
          },
          fileCount: 1,
        },
      ]);
    });

    it('refuses parameters that make no sense', async () => {
      const id = await finishedJob();
      for (const path of [
        'rows?limit=0',
        'rows?limit=1000',
        'rows?limit=x',
        'rows?q=a&q=b',
        'analysis?from=10/2026',
        'analysis?branch=a&branch=b',
        'export',
        'export?format=pdf',
        'export?format=csv&sep=|',
        'export?format=csv&bom=2',
        'export?format=csv&scope=mine',
      ]) {
        const { status } = await call('get', `jobs/${id}/${path}`);
        expect([path, status]).toEqual([path, 400]);
      }
    });

    it('TC-13: hides everything about the job of someone else', async () => {
      const id = await finishedJob();
      const calls = pipeline.calls.length;
      for (const path of ['', '/rows', '/analysis', '/export?format=xlsx']) {
        await call('get', `jobs/${id}${path}`, duc.cookie).expect(404);
        await call('get', `jobs/${UNKNOWN_ID}${path}`).expect(404);
        await call('get', `jobs/${id}${path}`, '').expect(401);
      }
      expect(pipeline.calls).toHaveLength(calls);
    });

    it('TC-20: hides the contents from admins too', async () => {
      const id = await finishedJob();
      await db.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [duc.id]);
      for (const path of ['', '/rows', '/analysis', '/export?format=xlsx']) {
        await call('get', `jobs/${id}${path}`, duc.cookie).expect(404);
      }
    });
  });

  describe('exports', () => {
    it.each([
      ['format=csv&sep=;&bom=0', 'csv', 'bao_cao_doanh_thu.csv'],
      ['format=png', 'png', 'bao_cao_doanh_thu.png.zip'],
    ])('GET export?%s sends a file', async (query, format, fileName) => {
      const id = await finishedJob();
      const res = await call('get', `jobs/${id}/export?${query}`)
        .buffer()
        .expect(200);
      expect(res.headers['content-disposition']).toBe(
        `attachment; filename=${fileName}`,
      );
      expect(res.text ?? res.body.toString()).toBe(`"${format}"`);
    });

    it('passes the options on and remembers the format', async () => {
      const id = await finishedJob();
      const name = encodeURIComponent('Báo cáo 1/2');
      const res = await call(
        'get',
        `jobs/${id}/export?format=csv&scope=all&sep=;&bom=0&branch=HN&name=${name}`,
      ).expect(200);
      expect(res.headers['content-disposition']).toContain(
        `filename*=UTF-8''${encodeURIComponent('Báo cáo 1_2.csv')}`,
      );
      expect(pipeline.callsTo('/export')).toMatchObject([
        {
          key: `results/${lan.id}/${id}.parquet`,
          format: 'csv',
          scope: 'all',
          sep: ';',
          bom: false,
          name: 'Báo cáo 1_2',
          filters: { branch: 'HN' },
          fileCount: 1,
          cleaning: { rules: RULES, rawRows: 3, cleanRows: 2 },
        },
      ]);
      await call('get', `jobs/${id}/export?format=json&as=sql`).expect(200);
      await call('post', `jobs/${id}/exports`)
        .send({ formats: ['pdf', 'sql'] })
        .expect(204);
      const [entry] = (await call('get', 'me/jobs')).body;
      expect(entry.exportedFormats).toEqual(['csv', 'sql', 'pdf']);
    });

    it('refuses to record nonsense, or on the job of someone else', async () => {
      const id = await finishedJob();
      const record = (formats: unknown, cookie = lan.cookie) =>
        call('post', `jobs/${id}/exports`, cookie).send({ formats });
      await record(['exe']).expect(400);
      await record([]).expect(400);
      await record(['pdf'], duc.cookie).expect(404);
    });

    it('3.4: tells when the result has expired', async () => {
      const id = await finishedJob();
      const message = 'Kết quả đã bị xóa khỏi máy chủ. Hãy tải file lên lại.';
      pipeline.handlers['/export'] = () => ({ status: 410, message });
      const res = await call('get', `jobs/${id}/export?format=csv`).expect(410);
      expect(res.body.message).toBe(message);
      const [entry] = (await call('get', 'me/jobs')).body;
      expect(entry.exportedFormats).toEqual([]);
    });
  });

  describe('history', () => {
    it('TC-17: lists my own runs, newest first', async () => {
      const first = await finishedJob(['Bán hàng.csv', 'b.xlsx']);
      const second = await finishedJob(['c.csv']);
      const { body } = await call('get', 'me/jobs').expect(200);
      expect(body).toEqual([
        {
          id: second,
          createdAt: expect.any(String),
          files: ['c.csv'],
          rawRows: 3,
          cleanRows: 2,
          revenue: 1500.5,
          exportedFormats: [],
          status: 'done',
        },
        expect.objectContaining({
          id: first,
          files: ['Bán hàng.csv', 'b.xlsx'],
        }),
      ]);
      const found = await call('get', 'me/jobs?q=BAN%20HANG').expect(200);
      expect(found.body.map((entry: { id: string }) => entry.id)).toEqual([
        first,
      ]);
      await call('get', 'me/jobs', duc.cookie).expect(200, []);
      await call('get', 'me/jobs', '').expect(401);
    });

    it('deletes a run with its result and its files', async () => {
      const id = await finishedJob();
      const [{ storage_key }] = await db.query(`SELECT storage_key FROM files`);
      await call('delete', `jobs/${id}`, duc.cookie).expect(404);
      expect(existsSync(resultFile(id))).toBe(true);

      await call('delete', `jobs/${id}`).expect(204);
      expect(existsSync(resultFile(id))).toBe(false);
      expect(existsSync(join(storageDir(), storage_key))).toBe(false);
      expect(await db.query(`SELECT id FROM files`)).toEqual([]);
      await call('delete', `jobs/${id}`).expect(404);
      expect(await audit()).toEqual([
        { action: 'job_create', target_label: 'a.csv' },
        { action: 'job_delete', target_label: 'a.csv' },
      ]);
    });

    it('keeps files that another run still uses', async () => {
      const file = await upload();
      const ids: string[] = [];
      for (let i = 0; i < 2; i++) {
        const { id } = (await create([file]).expect(202)).body;
        await finish(id);
        ids.push(id);
      }
      await call('delete', `jobs/${ids[0]}`).expect(204);
      await call('patch', `jobs/${ids[1]}`).send({ rules: RULES }).expect(202);
      expect((await finish(ids[1])).status).toBe('done');
    });

    it('leaves no result behind when a run is deleted halfway', async () => {
      const file = await upload();
      const release = holdPipeline();
      const slowClean = pipeline.handlers['/clean'];
      let written = false;
      pipeline.handlers['/clean'] = async (body) => {
        const answer = await slowClean(body);
        written = existsSync(join(storageDir(), body.output));
        return answer;
      };
      const { id } = (await create([file]).expect(202)).body;
      await vi.waitFor(() =>
        expect(pipeline.callsTo('/clean')).toHaveLength(1),
      );
      await call('delete', `jobs/${id}`).expect(204);
      release();
      await vi.waitFor(() => expect(written).toBe(true));
      await vi.waitFor(() => expect(existsSync(resultFile(id))).toBe(false));
    });
  });
});
