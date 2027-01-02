import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PipelineClient } from '../storage/pipeline.client.js';
import {
  incomingKey,
  StorageService,
  uploadKey,
} from '../storage/storage.service.js';

/** What the upload parser hands over. */
export interface Upload {
  originalname: string;
  size: number;
  /** The random name it was saved under. */
  filename: string;
}

/** What the pipeline finds in a file. */
interface FileContents {
  kind: 'csv' | 'xls';
  format: string;
  rows: number;
  junkRows: number;
  header: string[];
  preview: string[][];
  columnMap: Record<string, number>;
  branch: string;
}

export interface UploadedFile extends FileContents {
  id: string;
  name: string;
  sizeBytes: number;
}

// The type sent by the browser is not to be trusted. The pipeline has checked the extension.
const MIME_TYPES: Record<string, string> = {
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const MAX_NAME = 200;

/** Keeps the end, which has the extension. macOS sends accents apart from their letters. */
const cleanName = (name: string): string =>
  name
    .normalize('NFC')
    .replace(/\p{Cc}/gu, '')
    .trim()
    .slice(-MAX_NAME);

@Injectable()
export class FilesService {
  constructor(
    private readonly db: DataSource,
    private readonly storage: StorageService,
    private readonly pipeline: PipelineClient,
  ) {}

  async add(ownerId: string, upload: Upload): Promise<UploadedFile> {
    const incoming = incomingKey(upload.filename);
    const name = cleanName(upload.originalname);
    const id = randomUUID();
    const key = uploadKey(ownerId, id);
    try {
      const contents = await this.pipeline.post<FileContents>('/inspect', {
        key: incoming,
        name,
      });
      await this.storage.move(incoming, key);
      await this.db.query(
        `INSERT INTO files (id, owner_id, original_name, size_bytes, rows, mime, storage_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          id,
          ownerId,
          name,
          upload.size,
          contents.rows,
          MIME_TYPES[extname(name).toLowerCase()] ?? 'application/octet-stream',
          key,
        ],
      );
      return { id, name, sizeBytes: upload.size, ...contents };
    } catch (error) {
      await this.storage.remove(incoming, key);
      throw error;
    }
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const [[file]]: [{ storage_key: string }[], number] = await this.db.query(
      `UPDATE files SET deleted_at = now()
       WHERE id = $1 AND owner_id = $2 AND deleted_at IS NULL RETURNING storage_key`,
      [id, ownerId],
    );
    if (!file) throw new NotFoundException('Không tìm thấy file.');
    await this.storage.remove(file.storage_key);
    // The name is only worth keeping for the history of a run.
    await this.db.query(
      `DELETE FROM files f WHERE id = $1
       AND NOT EXISTS (SELECT 1 FROM job_files WHERE file_id = f.id)`,
      [id],
    );
  }
}
