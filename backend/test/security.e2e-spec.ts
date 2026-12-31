import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/core/configure-app.js';
import { appOrigin } from '../src/core/env.js';

describe('server configuration', () => {
  let app: NestExpressApplication;
  const pages = mkdtempSync(join(tmpdir(), 'pages-'));

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    writeFileSync(join(pages, 'index.html'), '<title>Trang chủ</title>');
    vi.stubEnv('FRONTEND_DIR', pages);
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });
  afterAll(async () => {
    await app.close();
    rmSync(pages, { recursive: true });
  });
  afterEach(() => vi.unstubAllEnvs());

  // An error answer too, not only a successful one.
  it.each(['/api/health', '/api/khong-co'])(
    'sends the security headers with %s',
    async (path) => {
      const { headers } = await request(app.getHttpServer()).get(path);
      expect(headers['content-security-policy']).toContain(
        "script-src 'self';",
      );
      expect(headers['content-security-policy']).toContain(
        "frame-ancestors 'none'",
      );
      expect(headers).toMatchObject({
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'same-origin',
        'cache-control': 'no-store',
      });
      expect(headers['strict-transport-security']).toMatch(/^max-age=\d{8}/);
      expect(headers['x-powered-by']).toBeUndefined();
    },
  );

  it('serves the frontend with the same headers', async () => {
    const res = await request(app.getHttpServer()).get('/').expect(200);
    expect(res.text).toContain('Trang chủ');
    expect(res.headers['content-security-policy']).toBeDefined();
    // Browsers ask again every time, so a new version shows up at once.
    expect(res.headers['cache-control']).toBe('public, max-age=0');
  });

  it('leaves HSTS out in development', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const { headers } = await request(app.getHttpServer()).get('/api/health');
    expect(headers['strict-transport-security']).toBeUndefined();
  });

  it('does not let other origins read answers', async () => {
    for (const method of ['get', 'options'] as const) {
      const { headers } = await request(app.getHttpServer())
        [method]('/api/health')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'POST');
      expect(headers['access-control-allow-origin']).toBeUndefined();
    }
  });

  describe('APP_URL', () => {
    const originFor = (NODE_ENV: string, APP_URL: string) => {
      vi.stubEnv('NODE_ENV', NODE_ENV);
      vi.stubEnv('APP_URL', APP_URL);
      return appOrigin;
    };

    it('must use HTTPS outside development', () => {
      expect(originFor('production', 'https://web.demo.vn/')()).toBe(
        'https://web.demo.vn',
      );
      expect(originFor('production', 'http://localhost:3000')()).toBe(
        'http://localhost:3000',
      );
      expect(originFor('production', 'http://web.demo.vn')).toThrow('https://');
      expect(originFor('production', '')).toThrow('APP_URL');
      expect(originFor('production', 'web.demo.vn')).toThrow('APP_URL');
    });

    it('is optional in development', () => {
      expect(originFor('development', '')()).toBe('http://localhost:5173');
      expect(originFor('development', 'http://192.168.1.5:5173')()).toBe(
        'http://192.168.1.5:5173',
      );
    });
  });
});
