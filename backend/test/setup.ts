import { requireEnv } from '../src/core/env.js';

// Tests drop every table, so they refuse to touch anything but a *_test database.
const url = requireEnv('TEST_DATABASE_URL');
if (!new URL(url).pathname.endsWith('_test')) {
  throw new Error(
    'TEST_DATABASE_URL phải trỏ tới database có tên kết thúc bằng _test.',
  );
}
process.env.DATABASE_URL = url;
