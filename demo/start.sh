#!/usr/bin/env bash
# Запуск в контейнере: Postgres, затем шлюз (наполняет базу и поднимает приложения).
set -euo pipefail
rm -f "$PGDATA/postmaster.pid"
pg_ctl -w -l /tmp/pg.log start
exec bun --max-http-header-size=131072 demo/gateway.ts
