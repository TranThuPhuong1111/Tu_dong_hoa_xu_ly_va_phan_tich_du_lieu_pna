import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/core/configure-app.js';
import { storageDir } from '../src/storage/storage.service.js';

export const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

export async function startApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  return app;
}

export interface TestUser {
  id: string;
  cookie: string;
}

export async function register(
  app: NestExpressApplication,
  name: string,
): Promise<TestUser> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({
      name,
      email: `${name.toLowerCase()}@demo.vn`,
      password: 'lan-hoa-sen',
    })
    .expect(201);
  const [cookie] = res.headers['set-cookie'] as unknown as string[];
  return { id: res.body.id, cookie: cookie.split(';')[0] };
}

type Handler = (body: any) => unknown;

/** Stands in for the Python service, whose own tests cover what it answers. */
export class FakePipeline {
  /** Answers by path. An answer with `status` is an error. */
  handlers: Record<string, Handler>;
  calls: { path: string; body: any }[];
  private server: Server;

  async start(): Promise<void> {
    this.reset();
    this.server = createServer(async (req, res) => {
      let text = '';
      for await (const chunk of req) text += chunk;
      const path = req.url!;
      const body = JSON.parse(text);
      this.calls.push({ path, body });
      const answer = (await this.handlers[path](body)) as { status?: number };
      res.statusCode = answer.status ?? 200;
      res.end(Buffer.isBuffer(answer) ? answer : JSON.stringify(answer));
    });
    await new Promise<void>((done) => this.server.listen(0, '127.0.0.1', done));
    const { port } = this.server.address() as AddressInfo;
    process.env.PIPELINE_URL = `http://127.0.0.1:${port}`;
  }

  stop(): void {
    this.server.closeAllConnections();
    this.server.close();
  }

  callsTo(path: string): any[] {
    return this.calls.filter((call) => call.path === path).map((c) => c.body);
  }

  reset(): void {
    this.calls = [];
    this.handlers = {
      '/inspect': () => ({
        kind: 'csv',
        format: 'UTF-8 · dấu ;',
        rows: 3,
        junkRows: 0,
        header: ['Mã đơn'],
        preview: [['A1']],
        columnMap: { order_id: 0 },
        branch: 'Hà Nội',
      }),
      '/clean': ({ output }) => {
        const path = join(storageDir(), output);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, 'result');
        return {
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
          revenue: 1500.5,
        };
      },
      '/rows': () => ({ total: 0, rows: [] }),
      '/analysis': () => ({ rows: 2 }),
      '/export': ({ format }) => Buffer.from(`"${format}"`),
    };
  }
}
