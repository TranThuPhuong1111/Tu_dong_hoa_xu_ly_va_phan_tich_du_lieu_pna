import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
if (existsSync(resolve(root, '.env'))) process.loadEnvFile(resolve(root, '.env'));
// The backend already has a PostgreSQL client.
const { Pool } = createRequire(resolve(root, 'backend/package.json'))('pg');

export const PASSWORD = 'lan-hoa-sen';

type Row = Record<string, unknown>;
interface Db {
  query(sql: string, values?: unknown[]): Promise<Row[]>;
}

export const test = base.extend<{ db: Db; watchErrors: void }, { pool: { end(): Promise<void> } }>({
  pool: [
    async ({}, use) => {
      const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
      await use(pool);
      await pool.end();
    },
    { scope: 'worker' },
  ],
  db: [
    async ({ pool }, use) => {
      const query = async (sql: string, values?: unknown[]) =>
        (await (pool as unknown as { query: Function }).query(sql, values)).rows;
      await query('TRUNCATE users, audit_logs, login_attempts, rate_limits CASCADE');
      await use({ query });
    },
    { auto: true },
  ],
  // Script errors and anything the Content-Security-Policy blocks fail the test.
  watchErrors: [
    async ({ context }, use) => {
      const errors: string[] = [];
      await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
      context.on('weberror', (e) => errors.push(e.error().message));
      context.on('console', (message) => {
        if (message.text().includes('Content Security Policy')) errors.push(message.text());
      });
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** Creates an account and logs this browser in to it. Returns its id. */
export async function register(
  context: BrowserContext,
  name: string,
  email: string,
): Promise<string> {
  const res = await context.request.post('/api/auth/register', {
    data: { name, email, password: PASSWORD },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).id;
}

export async function login(page: Page, identifier: string, password = PASSWORD): Promise<void> {
  await page.fill('#lgEmail', identifier);
  await page.fill('#lgPass', password);
  await page.click('#loginForm [type=submit]');
}

/** Opens a screen by its menu entry, also on a phone, where the menu may be out of view. */
export const openView = (page: Page, view: string): Promise<void> =>
  page.locator(`.st[data-v="${view}"]`).evaluate((button: HTMLElement) => button.click());

export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
    .toBeLessThanOrEqual(0);
}
