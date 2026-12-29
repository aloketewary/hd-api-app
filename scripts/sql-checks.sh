#!/usr/bin/env bash
# Runs every migration and every SQL check file on a throwaway local Postgres, then deletes it.
# Needs Postgres 14 or later on the PATH (initdb, pg_ctl, psql). On a Mac: brew install postgresql@14.
# Never touches your Supabase project. The check files expect an empty database, so do not point them at a real project.
# Usage: scripts/sql-checks.sh            (all checks)
#        scripts/sql-checks.sh billing    (only the files whose name contains "billing", migrations still all run)
set -euo pipefail
cd "$(dirname "$0")/.."
for tool in initdb pg_ctl psql createdb; do
  command -v "$tool" >/dev/null || { echo "Missing $tool. Install Postgres 14 or later and put it on your PATH." >&2; exit 2; }
done
filter="${1:-}"
dir="$(mktemp -d /tmp/hdchecks.XXXXXX)"
mkdir -p "$dir/sock"
cleanup() { pg_ctl -D "$dir/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$dir"; }
trap cleanup EXIT
initdb -D "$dir/data" -U postgres >/dev/null 2>&1
pg_ctl -D "$dir/data" -o "-p 54990 -k $dir/sock -c listen_addresses=''" -l "$dir/log" -w start >/dev/null
export PGHOST="$dir/sock" PGPORT=54990 PGUSER=postgres PGOPTIONS='-c client_min_messages=warning'
createdb hd
psql -d hd -v ON_ERROR_STOP=1 -q -f supabase/tests/local_stub.sql
for file in supabase/migrations/*.sql; do
  psql -d hd -v ON_ERROR_STOP=1 -q -f "$file" >/dev/null || { echo "MIGRATION FAILED: $file" >&2; exit 1; }
done
echo "migrations: ok ($(ls supabase/migrations/*.sql | wc -l | tr -d ' ') files)"
# Each file runs in its own transaction that ends in ROLLBACK, so the order does not matter.
status=0
for name in smoke_checks tenant_checks foundation_checks dashboard_checks parties_checks billing_checks sales_checks quotes_checks khata_checks returns_checks referrals_checks receiving_checks attention_checks bill_formats_checks validation_checks; do
  [[ -n "$filter" && "$name" != *"$filter"* ]] && continue
  if out="$(psql -d hd -v ON_ERROR_STOP=1 -q -f "supabase/tests/$name.sql" 2>&1)"; then
    echo "$name: ok"
  else
    echo "$name: FAILED"
    echo "$out" | grep -E "FAIL|ERROR" | head -3 | sed 's/^/    /'
    status=1
  fi
done
exit $status
