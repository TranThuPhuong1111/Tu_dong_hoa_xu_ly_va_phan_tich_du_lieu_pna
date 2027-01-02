import './setup.js';
import { DataSource } from 'typeorm';
import { dataSourceOptions } from '../src/database/data-source.js';

/** The app reads its tables as soon as it starts, so they must be there before. */
export default async function setup(): Promise<void> {
  const db = await new DataSource(dataSourceOptions()).initialize();
  await db.dropDatabase();
  await db.runMigrations();
  await db.destroy();
}
