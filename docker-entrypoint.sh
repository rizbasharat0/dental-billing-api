#!/bin/sh
# Container start: apply migrations, seed demo data if asked (idempotent), start the API.
set -e
node dist/database/migrate.js
if [ "${SEED_DEMO_DATA:-false}" = "true" ]; then
  node dist/database/seed.js
fi
exec node dist/main.js
