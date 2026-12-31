import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/core/configure-app.js';

describe('GET /api/health', () => {
  let app: NestExpressApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterEach(() => app.close());

  it('returns ok when the database answers', () =>
    request(app.getHttpServer()).get('/api/health').expect(200, { ok: true }));

  it('returns 503 when the database is down', async () => {
    vi.spyOn(app.get(DataSource), 'query').mockRejectedValue(new Error('down'));
    const res = await request(app.getHttpServer())
      .get('/api/health')
      .expect(503);
    expect(res.body.message).toBe('Không kết nối được cơ sở dữ liệu.');
  });
});
