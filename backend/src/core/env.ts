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
