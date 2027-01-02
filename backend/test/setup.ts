import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { requireEnv } from '../src/core/env.js';

// Tests drop every table, so they refuse to touch anything but a *_test database.
const url = requireEnv('TEST_DATABASE_URL');
if (!new URL(url).pathname.endsWith('_test')) {
  throw new Error(
    'TEST_DATABASE_URL phải trỏ tới database có tên kết thúc bằng _test.',
  );
}
process.env.DATABASE_URL = url;

// Whatever .env says, tests see the same settings and never reach a real mail server.
Object.assign(process.env, {
  APP_URL: 'https://web.demo.vn',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1',
  SMTP_USER: '',
  SMTP_PASS: '',
  MAIL_FROM: 'test@demo.vn',
  STORAGE_DIR: join(tmpdir(), 'dataflow-test-storage'),
  // Nothing listens there. Specs that need the pipeline start a stand-in.
  PIPELINE_URL: 'http://127.0.0.1:1',
  FILE_RETENTION_DAYS: '',
});
