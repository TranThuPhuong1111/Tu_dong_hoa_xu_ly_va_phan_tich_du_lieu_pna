import { join } from 'node:path';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { requireEnv } from '../core/env.js';

export function dataSourceOptions(
  url = requireEnv('DATABASE_URL'),
): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    // The schema only ever changes through migrations.
    synchronize: false,
    migrations: [join(import.meta.dirname, 'migrations/*.{ts,js}')],
  };
}

/** Used by the TypeORM CLI (npm run migration:run). */
export default new DataSource(dataSourceOptions());
