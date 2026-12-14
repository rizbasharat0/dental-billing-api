/**
 * Test defaults. CI and local runs can override DATABASE_URL / REDIS_URL.
 * Redis DB 1 keeps test jobs away from a dev server using DB 0.
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgres://postgres:postgres@localhost:5432/dental_billing_test';
process.env.REDIS_URL ??= 'redis://localhost:6379/1';
process.env.JWT_SECRET ??= 'test-secret-test-secret-test-secret-test';
process.env.CLEARINGHOUSE_LATENCY_MS = '0';
process.env.CLEARINGHOUSE_FAILURE_RATE = '0';
process.env.QUEUE_ATTEMPTS = '3';
process.env.QUEUE_BACKOFF_MS = '50';
