import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { INCOMING, RESULTS, storageDir, UPLOADS } from './storage.service.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const DEFAULT_DAYS = 30;

export function retentionDays(): number {
  const days = Number(process.env.FILE_RETENTION_DAYS || DEFAULT_DAYS);
  if (!Number.isInteger(days) || days < 1) {
    throw new Error('FILE_RETENTION_DAYS trong .env phải là số nguyên từ 1.');
  }
  return days;
}

/** Task 3.5: deletes uploads and results after some days. History and metadata stay. */
@Injectable()
export class RetentionService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(RetentionService.name);
  private readonly days = retentionDays();
  private timer: NodeJS.Timeout;

  constructor(private readonly db: DataSource) {}

  onApplicationBootstrap(): void {
    const run = () =>
      void this.deleteExpired().catch((error) => this.logger.error(error));
    run();
    this.timer = setInterval(run, HOUR_MS);
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  async deleteExpired(): Promise<void> {
    await this.db.query(
      `UPDATE files SET deleted_at = now()
       WHERE deleted_at IS NULL AND created_at < now() - make_interval(days => $1)`,
      [this.days],
    );
    // Going by the age on disk also catches files whose row is gone.
    await this.deleteOlderThan(UPLOADS, this.days * DAY_MS);
    await this.deleteOlderThan(RESULTS, this.days * DAY_MS);
    await this.deleteOlderThan(INCOMING, HOUR_MS);
  }

  private async deleteOlderThan(folder: string, age: number): Promise<void> {
    const root = join(storageDir(), folder);
    const entries = await readdir(root, {
      recursive: true,
      withFileTypes: true,
    }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      // Someone may delete the file in the meantime.
      const info = await stat(path).catch(() => null);
      if (info && info.mtimeMs < Date.now() - age)
        await rm(path, { force: true });
    }
  }
}
