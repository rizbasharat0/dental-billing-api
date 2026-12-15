#!/bin/sh
# All-in-one start for a single free container (Dockerfile.all-in-one, live demo):
# Postgres, Redis and the API run together. Data is ephemeral: every restart
# starts from an empty database, and the demo seed runs again.
set -eu

DATA="${DATA_DIR:-$HOME/data}"
# Alpine puts Postgres in /usr/libexec/postgresqlNN, Debian/Ubuntu in /usr/lib/postgresql/NN/bin.
PGBIN=""
for f in /usr/libexec/postgresql*/initdb /usr/lib/postgresql/*/bin/initdb; do
  if [ -x "$f" ]; then PGBIN="$(dirname "$f")"; break; fi
done
[ -n "$PGBIN" ] || PGBIN="$(dirname "$(command -v initdb)")"
mkdir -p "$DATA"

if [ ! -s "$DATA/pg/PG_VERSION" ]; then
  "$PGBIN/initdb" -D "$DATA/pg" -U postgres --auth=trust -E UTF8 >/dev/null
fi
"$PGBIN/pg_ctl" -D "$DATA/pg" -l "$DATA/postgres.log" -w \
  -o "-c listen_addresses=127.0.0.1 -c port=5432 -c unix_socket_directories=$DATA -c shared_buffers=32MB -c max_connections=30" start
"$PGBIN/psql" -h 127.0.0.1 -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'dental_billing'" | grep -q 1 \
  || "$PGBIN/createdb" -h 127.0.0.1 -U postgres dental_billing

# BullMQ needs noeviction; nothing is persisted.
redis-server --bind 127.0.0.1 --port 6379 --maxmemory 64mb --maxmemory-policy noeviction \
  --save '' --appendonly no --dir "$DATA" --daemonize yes

export DATABASE_URL="${DATABASE_URL:-postgres://postgres@127.0.0.1:5432/dental_billing}"
export REDIS_URL="${REDIS_URL:-redis://127.0.0.1:6379}"
# A fresh random secret per container start; tokens simply expire on restart.
export JWT_SECRET="${JWT_SECRET:-$(head -c 48 /dev/urandom | base64 | tr -d '\n')}"
export SEED_DEMO_DATA="${SEED_DEMO_DATA:-true}"

exec ./docker-entrypoint.sh
