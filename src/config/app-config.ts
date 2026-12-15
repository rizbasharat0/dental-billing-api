import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from './env.validation';

/** ConfigService typed against the validated env, so get() returns real types. */
export type AppConfigService = ConfigService<EnvironmentVariables, true>;

/** Parses a redis:// or rediss:// URL into the options BullMQ/ioredis expect. */
export function redisConnectionFromUrl(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    // redis://host:6379/1 selects database 1 (the path is the DB index).
    db: Number(u.pathname.slice(1) || 0),
    username: u.username || undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    tls: u.protocol === 'rediss:' ? {} : undefined,
    // Required by BullMQ workers: never give up on a blocking command.
    maxRetriesPerRequest: null,
  };
}
