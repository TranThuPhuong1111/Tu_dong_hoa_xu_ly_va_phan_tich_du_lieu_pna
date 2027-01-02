import {
  HttpException,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  CLEAN_TIMEOUT_MS,
  PipelineClient,
} from '../storage/pipeline.client.js';
import { resultKey, StorageService } from '../storage/storage.service.js';
import type { RulesDto } from './dto.js';

/** Leaves room in the pipeline for uploads and for the screens of other people. */
const MAX_RUNNING = 2;

/** `jobs.summary_json`. Admins must never get it. */
export interface JobSummary {
  ruleCounts: Record<string, number>;
  diffs: { column: string; before: string; after: string; file: string }[];
  revenue: number;
}

/** Cleans the files of queued jobs in the background, a few at a time. */
@Injectable()
export class JobRunner implements OnApplicationBootstrap {
  private readonly logger = new Logger(JobRunner.name);
  private readonly waiting: string[] = [];
  private running = 0;

  constructor(
    private readonly db: DataSource,
    private readonly storage: StorageService,
    private readonly pipeline: PipelineClient,
  ) {}

  /** Picks up what a restart interrupted. This assumes a single backend process. */
  async onApplicationBootstrap(): Promise<void> {
    const jobs: { id: string }[] = await this.db.query(
      `SELECT id FROM jobs WHERE status IN ('queued', 'running') ORDER BY created_at`,
    );
    for (const { id } of jobs) this.enqueue(id);
  }

  enqueue(id: string): void {
    this.waiting.push(id);
    this.startNext();
  }

  private startNext(): void {
    if (this.running >= MAX_RUNNING) return;
    const id = this.waiting.shift();
    if (!id) return;
    this.running++;
    void this.run(id)
      .catch((error) => this.logger.error(error))
      .finally(() => {
        this.running--;
        this.startNext();
      });
  }

  private async run(id: string): Promise<void> {
    const [[job]]: [{ owner_id: string; rules: RulesDto }[], number] =
      await this.db.query(
        `UPDATE jobs SET status = 'running' WHERE id = $1 AND status IN ('queued', 'running')
         RETURNING owner_id, rules`,
        [id],
      );
    if (!job) return;

    const output = resultKey(job.owner_id, id);
    let saved: number;
    try {
      const files: object[] = await this.db.query(
        `SELECT f.storage_key AS "key", f.original_name AS "name", jf.branch, jf.column_map AS "columnMap"
         FROM job_files jf JOIN files f ON f.id = jf.file_id
         WHERE jf.job_id = $1 ORDER BY jf.position`,
        [id],
      );
      const { rawRows, cleanRows, ruleCounts, diffs, revenue } =
        await this.pipeline.post<
          JobSummary & { rawRows: number; cleanRows: number }
        >('/clean', { files, rules: job.rules, output }, CLEAN_TIMEOUT_MS);
      const summary: JobSummary = { ruleCounts, diffs, revenue };
      [, saved] = await this.db.query(
        `UPDATE jobs SET status = 'done', raw_rows = $2, clean_rows = $3, summary_json = $4, finished_at = now()
         WHERE id = $1`,
        [id, rawRows, cleanRows, JSON.stringify(summary)],
      );
    } catch (error) {
      const known = error instanceof HttpException;
      if (!known) this.logger.error(error);
      [, saved] = await this.db.query(
        `UPDATE jobs SET status = 'error', error_message = $2, finished_at = now() WHERE id = $1`,
        [
          id,
          known ? error.message : 'Không xử lý được dữ liệu. Vui lòng thử lại.',
        ],
      );
    }
    // The user deleted the job while it was running.
    if (!saved) await this.storage.remove(output);
  }
}
