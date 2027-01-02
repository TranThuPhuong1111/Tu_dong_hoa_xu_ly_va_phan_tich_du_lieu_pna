// The real app as it is deployed: the backend serves the built pages, with production settings.
// It uses the test database, which is emptied first, and the real pipeline service.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
if (existsSync(resolve(root, '.env'))) process.loadEnvFile(resolve(root, '.env'));

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('TEST_DATABASE_URL phải trỏ tới database có tên kết thúc bằng _test.');
}
const storage = mkdtempSync(join(tmpdir(), 'dataflow-e2e-'));
Object.assign(process.env, {
  NODE_ENV: 'production',
  DATABASE_URL: url,
  PORT: '3100',
  APP_URL: 'http://localhost:3100',
  FRONTEND_DIR: resolve(root, 'frontend/dist'),
  STORAGE_DIR: storage,
  PIPELINE_URL: 'http://127.0.0.1:8100',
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

const venv = ['bin/python', 'Scripts/python.exe']
  .map((path) => resolve(root, 'pipeline/.venv', path))
  .find(existsSync);
const pipeline = spawn(
  venv ?? 'python',
  ['-m', 'uvicorn', 'app.main:app', '--port', '8100', '--log-level', 'warning'],
  { cwd: resolve(root, 'pipeline'), stdio: 'inherit' },
);
pipeline.on('error', (error) => {
  throw new Error('Không chạy được pipeline. Xem mục cài đặt trong README.', { cause: error });
});
process.on('exit', () => {
  pipeline.kill();
  rmSync(storage, { recursive: true, force: true });
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit());

const pipelineReady = () =>
  fetch(`${process.env.PIPELINE_URL}/health`).then(
    (res) => res.ok,
    () => false,
  );
while (!(await pipelineReady())) await new Promise((done) => setTimeout(done, 200));

await import('../../backend/dist/main.js');
