#!/usr/bin/env bash
# Пустая демо-база с полной схемой (шаблон demo_template) — по образцу
# db/test/build-schema.sh, плюс то, что в живом Supabase делает сам Supabase:
# права ролей по умолчанию, роль PostgREST и auth.uid() из claims.
#   bash demo/build-db.sh postgres://postgres@127.0.0.1:5432
set -euo pipefail
export LC_ALL=C # порядок файлов по байтам, как у мигратора
ADMIN="${1:?postgres://user@host:port}"
DB="$ADMIN/demo_template"
HERE="$(cd "$(dirname "$0")" && pwd)"
SQL="$(cd "$HERE/../db" && pwd)"

psql "$ADMIN/postgres" -q -X -v ON_ERROR_STOP=1 -c "drop database if exists demo_template" -c "create database demo_template"
psql "$DB" -q -X -v ON_ERROR_STOP=1 -f "$SQL/test/stubs.sql" -f "$HERE/supabase.sql" >/dev/null 2>&1
for pass in 1 2 3; do
  for f in "$SQL"/*.sql; do
    psql "$DB" -q -X -v ON_ERROR_STOP=0 -f "$f" >/dev/null 2>&1 || true
  done
done
psql "$DB" -q -X -v ON_ERROR_STOP=1 -f "$SQL/test/fixups.sql" >/dev/null 2>&1
for f in "$SQL"/migrations/*.sql; do
  if ! out=$(psql "$DB" -q -X -v ON_ERROR_STOP=1 -1 -f "$f" 2>&1 >/dev/null); then
    echo "Миграция не выполнилась: $(basename "$f")" >&2; echo "$out" | grep -v NOTICE >&2; exit 1
  fi
done
psql "$DB" -q -X -v ON_ERROR_STOP=1 -f "$HERE/after.sql"
echo "Шаблон базы собран"
