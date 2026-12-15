import { DataSource, DataSourceOptions } from 'typeorm';
import { ENTITIES } from './entities';
import { InitialSchema1765700000000 } from './migrations/1765700000000-InitialSchema';
import { ArAgingIndex1765700000001 } from './migrations/1765700000001-ArAgingIndex';

export const MIGRATIONS = [InitialSchema1765700000000, ArAgingIndex1765700000001];

/**
 * Single source of truth for the DB connection, used by the Nest app, the
 * migration runner and the seed script. synchronize is always false: the
 * schema only ever changes through the migrations above.
 */
export function buildDataSourceOptions(env: {
  DATABASE_URL: string;
  DATABASE_SSL?: boolean;
}): DataSourceOptions {
  return {
    type: 'postgres',
    url: env.DATABASE_URL,
    // Hosted Postgres (e.g. Neon) needs TLS; the server certificate is verified.
    ssl: env.DATABASE_SSL ? true : false,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    synchronize: false,
    migrationsRun: false,
    migrationsTransactionMode: 'each',
  };
}

/** Standalone DataSource for scripts (migrate, seed) that run outside Nest. */
export function createStandaloneDataSource(): DataSource {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  return new DataSource(
    buildDataSourceOptions({ DATABASE_URL: url, DATABASE_SSL: process.env.DATABASE_SSL === 'true' }),
  );
}
