// The real app as it is deployed: the backend serves the built pages, with production settings.
// It uses the test database, which is emptied first.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
if (existsSync(resolve(root, '.env'))) process.loadEnvFile(resolve(root, '.env'));

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('TEST_DATABASE_URL phải trỏ tới database có tên kết thúc bằng _test.');
}
Object.assign(process.env, {
  NODE_ENV: 'production',
  DATABASE_URL: url,
  PORT: '3100',
  APP_URL: 'http://localhost:3100',
  FRONTEND_DIR: resolve(root, 'frontend/dist'),
  TRUST_PROXY: '0',
  // Nothing listens there, so no mail ever leaves.
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1',
  SMTP_USER: '',
  MAIL_FROM: 'test@demo.vn',
});

const { default: dataSource } = await import('../../backend/dist/database/data-source.js');
await dataSource.initialize();
await dataSource.dropDatabase();
await dataSource.runMigrations();
await dataSource.destroy();

await import('../../backend/dist/main.js');
