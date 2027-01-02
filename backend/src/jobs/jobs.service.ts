import {
  ConflictException,
  GoneException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.module.js';
import type { AuthUser } from '../auth/decorators.js';
import { fold } from '../core/text.js';
import { PipelineClient } from '../storage/pipeline.client.js';
import { resultKey, StorageService } from '../storage/storage.service.js';
import type {
  AnalysisQuery,
  CreateJobDto,
  ExportQuery,
  RowsQuery,
  RulesDto,
} from './dto.js';
import { JobRunner, type JobSummary } from './job-runner.service.js';

/** Runs one person may have waiting or in progress, so that nobody can block the others. */
const MAX_ACTIVE = 5;
const DEFAULT_NAME = 'bao_cao_doanh_thu';

type JobStatus = 'queued' | 'running' | 'done' | 'error';

export interface Job {
  id: string;
  status: JobStatus;
  errorMessage: string | null;
  createdAt: Date;
  files: { id: string; name: string; branch: string }[];
  rules: RulesDto;
  rawRows: number | null;
  cleanRows: number | null;
  ruleCounts: JobSummary['ruleCounts'] | null;
  diffs: JobSummary['diffs'];
}

export interface HistoryEntry {
  id: string;
  createdAt: Date;
  files: string[];
  rawRows: number | null;
  cleanRows: number | null;
  revenue: number | null;
  exportedFormats: string[];
  status: JobStatus;
}

export interface QueuedJob {
  id: string;
  status: 'queued';
}

@Injectable()
export class JobsService {
  constructor(
    private readonly db: DataSource,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly pipeline: PipelineClient,
    private readonly runner: JobRunner,
  ) {}

  async create(
    user: AuthUser,
    { files, rules }: CreateJobDto,
    ip?: string,
  ): Promise<QueuedJob> {
    const { id, names } = await this.db.transaction(async (tx) => {
      await this.checkActiveRuns(tx, user.id);
      const found: { id: string; name: string }[] = await tx.query(
        `SELECT id, original_name AS name FROM files
         WHERE owner_id = $1 AND deleted_at IS NULL AND id = ANY($2) FOR SHARE`,
        [user.id, files.map(({ fileId }) => fileId)],
      );
      if (found.length !== files.length) {
        throw new NotFoundException(
          'Không tìm thấy file. Hãy tải file lên lại.',
        );
      }
      const [job]: { id: string }[] = await tx.query(
        `INSERT INTO jobs (owner_id, rules) VALUES ($1, $2) RETURNING id`,
        [user.id, JSON.stringify(rules)],
      );
      for (const [position, file] of files.entries()) {
        await tx.query(
          `INSERT INTO job_files (job_id, file_id, position, branch, column_map)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            job.id,
            file.fileId,
            position,
            file.branch,
            JSON.stringify(file.columnMap),
          ],
        );
      }
      return { id: job.id, names: found.map(({ name }) => name) };
    });
    await this.audit.log(user.id, 'job_create', {
      targetType: 'job',
      targetId: id,
      targetLabel: names.join(', '),
      ip,
    });
    this.runner.enqueue(id);
    return { id, status: 'queued' };
  }

  async rerun(
    ownerId: string,
    id: string,
    rules: RulesDto,
  ): Promise<QueuedJob> {
    await this.db.transaction(async (tx) => {
      const [job]: { status: JobStatus; complete: boolean }[] = await tx.query(
        `SELECT status, NOT EXISTS (
                  SELECT 1 FROM job_files jf JOIN files f ON f.id = jf.file_id
                  WHERE jf.job_id = j.id AND f.deleted_at IS NOT NULL
                ) AS "complete"
         FROM jobs j WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
        [id, ownerId],
      );
      if (!job) throw notFound();
      if (job.status !== 'done' && job.status !== 'error') throw notFinished();
      // Better to keep the old result than to lose it to a run that must fail.
      if (!job.complete) {
        throw new GoneException(
          'File đã bị xóa khỏi máy chủ. Hãy tải file lên lại.',
        );
      }
      await this.checkActiveRuns(tx, ownerId);
      // The status leaves "done" before the answer, so the next poll cannot read old figures.
      await tx.query(
        `UPDATE jobs SET status = 'queued', rules = $2, raw_rows = NULL, clean_rows = NULL,
                         summary_json = NULL, error_message = NULL, finished_at = NULL
         WHERE id = $1`,
        [id, JSON.stringify(rules)],
      );
    });
    this.runner.enqueue(id);
    return { id, status: 'queued' };
  }

  async get(ownerId: string, id: string): Promise<Job> {
    const [job]: Job[] = await this.db.query(
      `SELECT j.id, j.status, j.error_message AS "errorMessage", j.created_at AS "createdAt",
              (SELECT coalesce(json_agg(json_build_object(
                        'id', f.id, 'name', f.original_name, 'branch', jf.branch
                      ) ORDER BY jf.position), '[]')
               FROM job_files jf JOIN files f ON f.id = jf.file_id WHERE jf.job_id = j.id) AS "files",
              j.rules, j.raw_rows AS "rawRows", j.clean_rows AS "cleanRows",
              j.summary_json->'ruleCounts' AS "ruleCounts",
              coalesce(j.summary_json->'diffs', '[]') AS "diffs"
       FROM jobs j WHERE j.id = $1 AND j.owner_id = $2`,
      [id, ownerId],
    );
    if (!job) throw notFound();
    return job;
  }

  async rows(
    ownerId: string,
    id: string,
    { q, limit }: RowsQuery,
  ): Promise<object> {
    await this.getFinished(ownerId, id);
    return this.pipeline.post('/rows', {
      key: resultKey(ownerId, id),
      q,
      limit,
    });
  }

  async analysis(
    ownerId: string,
    id: string,
    filters: AnalysisQuery,
  ): Promise<object> {
    const job = await this.getFinished(ownerId, id);
    return this.pipeline.post('/analysis', {
      key: resultKey(ownerId, id),
      filters,
      fileCount: job.files.length,
    });
  }

  async export(
    ownerId: string,
    id: string,
    query: ExportQuery,
  ): Promise<{ content: Buffer; fileName: string }> {
    const job = await this.getFinished(ownerId, id);
    const { format, scope, sep, from, branch, category, channel } = query;
    const name = query.name || DEFAULT_NAME;
    const content = await this.pipeline.download('/export', {
      key: resultKey(ownerId, id),
      filters: { from, branch, category, channel },
      fileCount: job.files.length,
      cleaning: job,
      format,
      scope,
      name,
      sep,
      bom: query.bom === '1',
    });
    await this.recordExports(ownerId, id, [query.as ?? format]);
    // Four images travel as one archive.
    const extension = format === 'png' ? 'png.zip' : format;
    return { content, fileName: `${name}.${extension}` };
  }

  async recordExports(
    ownerId: string,
    id: string,
    formats: string[],
  ): Promise<void> {
    const [, changed]: [unknown, number] = await this.db.query(
      `UPDATE jobs SET exported_formats = exported_formats || ARRAY(
         SELECT DISTINCT format FROM unnest($3::text[]) AS format WHERE format <> ALL (exported_formats)
       ) WHERE id = $1 AND owner_id = $2`,
      [id, ownerId, formats],
    );
    if (!changed) throw notFound();
  }

  async list(ownerId: string, q = ''): Promise<HistoryEntry[]> {
    const jobs: HistoryEntry[] = await this.db.query(
      `SELECT j.id, j.created_at AS "createdAt",
              ARRAY(SELECT f.original_name FROM job_files jf JOIN files f ON f.id = jf.file_id
                    WHERE jf.job_id = j.id ORDER BY jf.position) AS "files",
              j.raw_rows AS "rawRows", j.clean_rows AS "cleanRows",
              (j.summary_json->>'revenue')::float8 AS "revenue",
              j.exported_formats AS "exportedFormats", j.status
       FROM jobs j WHERE j.owner_id = $1 ORDER BY j.created_at DESC`,
      [ownerId],
    );
    const wanted = fold(q);
    return jobs.filter(({ files }) => fold(files.join(' ')).includes(wanted));
  }

  /** Takes the uploaded files along, unless another run still uses them. */
  async remove(user: AuthUser, id: string, ip?: string): Promise<void> {
    const files = await this.db.transaction(async (tx) => {
      const [locked]: { id: string }[] = await tx.query(
        `SELECT id FROM jobs WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
        [id, user.id],
      );
      if (!locked) throw notFound();
      const files: { id: string; name: string }[] = await tx.query(
        `SELECT f.id, f.original_name AS name FROM job_files jf JOIN files f ON f.id = jf.file_id
         WHERE jf.job_id = $1 ORDER BY jf.position FOR UPDATE OF f`,
        [id],
      );
      await tx.query(`DELETE FROM jobs WHERE id = $1`, [id]);
      const [unused]: [{ storage_key: string }[], number] = await tx.query(
        `DELETE FROM files f WHERE id = ANY($1)
         AND NOT EXISTS (SELECT 1 FROM job_files WHERE file_id = f.id) RETURNING storage_key`,
        [files.map((file) => file.id)],
      );
      return {
        names: files.map(({ name }) => name),
        keys: unused.map((file) => file.storage_key),
      };
    });
    await this.storage.remove(resultKey(user.id, id), ...files.keys);
    await this.audit.log(user.id, 'job_delete', {
      targetType: 'job',
      targetId: id,
      targetLabel: files.names.join(', '),
      ip,
    });
  }

  private async checkActiveRuns(
    tx: EntityManager,
    ownerId: string,
  ): Promise<void> {
    // Makes two requests at once wait for each other, so that both are counted.
    await tx.query(`SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, [ownerId]);
    const [{ active }]: [{ active: number }] = await tx.query(
      `SELECT count(*)::int AS active FROM jobs
       WHERE owner_id = $1 AND status IN ('queued', 'running')`,
      [ownerId],
    );
    if (active >= MAX_ACTIVE) {
      throw new HttpException(
        'Bạn đang có nhiều lần xử lý chưa xong. Hãy chờ một lát rồi thử lại.',
        429,
      );
    }
  }

  private async getFinished(ownerId: string, id: string): Promise<Job> {
    const job = await this.get(ownerId, id);
    if (job.status !== 'done') throw notFinished();
    return job;
  }
}

const notFound = () => new NotFoundException('Không tìm thấy lần xử lý này.');
const notFinished = () => new ConflictException('Dữ liệu chưa xử lý xong.');
