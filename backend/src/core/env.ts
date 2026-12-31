import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// The single .env file lives at the repo root; real environment variables win over it.
const envFile = resolve(import.meta.dirname, '../../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

/** Anything else, a missing or mistyped NODE_ENV included, is treated as production. */
export const isDevelopment = (): boolean =>
  process.env.NODE_ENV === 'development';

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Thiếu biến môi trường ${name}. Chép .env.example thành .env rồi điền giá trị.`,
    );
  }
  return value;
}

/** Where people open the site, for links in mails and for telling its own pages apart. */
export function appOrigin(): string {
  const value = isDevelopment()
    ? process.env.APP_URL || 'http://localhost:5173'
    : requireEnv('APP_URL');
  const url = URL.canParse(value) ? new URL(value) : null;
  // The session cookie only travels over HTTPS there, so nobody could log in without it.
  // Browsers make an exception for localhost.
  const allowed =
    url?.protocol === 'https:' ||
    (url?.protocol === 'http:' &&
      (isDevelopment() || url.hostname === 'localhost'));
  if (!url || !allowed) {
    throw new Error(
      'APP_URL trong .env phải là địa chỉ đầy đủ bắt đầu bằng https://, ví dụ https://web.vidu.vn.',
    );
  }
  return url.origin;
}
