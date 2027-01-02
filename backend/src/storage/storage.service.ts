import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';

/** The pipeline service reads and writes the same directory. */
export const storageDir = (): string =>
  resolve(
    process.env.STORAGE_DIR || join(import.meta.dirname, '../../../storage'),
  );

/** Uploads wait here until they pass every check. */
export const INCOMING = 'incoming';
export const UPLOADS = 'uploads';
export const RESULTS = 'results';
const TICKETS = 'tickets';

// Every key is made of ids from the server, never of text from a user.
export const incomingKey = (name: string): string => `${INCOMING}/${name}`;
export const uploadKey = (ownerId: string, name: string): string =>
  `${UPLOADS}/${ownerId}/${name}`;
export const resultKey = (ownerId: string, jobId: string): string =>
  `${RESULTS}/${ownerId}/${jobId}.parquet`;
export const ticketKey = (ownerId: string, name: string): string =>
  `${TICKETS}/${ownerId}/${name}`;

/** The only code that touches the disk, so moving to S3 later means changing this file. */
@Injectable()
export class StorageService {
  read(key: string): Promise<Buffer> {
    return readFile(this.path(key));
  }

  async write(key: string, content: Buffer): Promise<void> {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }

  async move(from: string, to: string): Promise<void> {
    const path = this.path(to);
    await mkdir(dirname(path), { recursive: true });
    await rename(this.path(from), path);
  }

  /** Files that are already gone are fine. */
  async remove(...keys: string[]): Promise<void> {
    await Promise.all(keys.map((key) => rm(this.path(key), { force: true })));
  }

  private path(key: string): string {
    return join(storageDir(), key);
  }
}
