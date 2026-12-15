import { redisConnectionFromUrl } from './app-config';

describe('redisConnectionFromUrl', () => {
  it('reads host, port, password and database index', () => {
    expect(redisConnectionFromUrl('redis://:s3cret@cache.internal:6380/2')).toMatchObject({
      host: 'cache.internal',
      port: 6380,
      password: 's3cret',
      db: 2,
      tls: undefined,
    });
  });

  it('defaults to port 6379 and database 0, and enables TLS for rediss://', () => {
    expect(redisConnectionFromUrl('rediss://default:pw@example.com')).toMatchObject({
      port: 6379,
      db: 0,
      username: 'default',
      tls: {},
    });
  });
});
