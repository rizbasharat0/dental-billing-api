import IORedis from 'ioredis';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../src/database/data-source';
import './setup-env';

/** Fresh schema via the real migrations (never synchronize), and an empty Redis DB. */
export default async function globalSetup() {
  const ds = await new DataSource(
    buildDataSourceOptions({ DATABASE_URL: process.env.DATABASE_URL! }),
  ).initialize();
  await ds.query('DROP SCHEMA public CASCADE');
  await ds.query('CREATE SCHEMA public');
  await ds.runMigrations();
  await ds.destroy();

  const redis = new IORedis(process.env.REDIS_URL!);
  await redis.flushdb();
  redis.disconnect();
}
