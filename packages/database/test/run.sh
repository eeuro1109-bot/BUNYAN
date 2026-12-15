#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
source packages/database/tools.sh
umask 077
base=$(mktemp -d /tmp/bunyan-test.XXXXXXXX)
cleanup(){
  if [[ -f "$base/data/postmaster.pid" ]]; then
    pg_ctl -D "$base/data" -m fast -w stop >/dev/null || return 1
  fi
  rm -rf -- "${base:?}"
}
trap cleanup EXIT
export PGHOST="$base" PGUSER=bootstrap PGDATABASE=postgres PGPORT=5432
initdb -D "$base/data" -U bootstrap --encoding=UTF8 --locale=C --auth-local=trust --auth-host=reject >/dev/null
pg_ctl -D "$base/data" -l "$base/log" -o "-k $base -c listen_addresses='' " -w start
psql -X -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE bunyan_runtime NOLOGIN;
CREATE ROLE test_app LOGIN IN ROLE bunyan_runtime;
CREATE ROLE test_owner LOGIN;
CREATE DATABASE isolated OWNER test_owner;
CREATE DATABASE restored OWNER test_owner;
SQL
export PGUSER=test_owner PGDATABASE=isolated
migrate(){ node packages/database/src/migrate.ts; }
migrate & first=$!
migrate
wait "$first"
migrate
test "$(psql -XAtc "SELECT count(*) FROM bunyan_meta.migrations")" -eq "$(find packages/database/migrations -name '*.sql' | wc -l)"
test "$(psql -XAtc "SELECT count(*) FROM pg_tables WHERE schemaname='bunyan'")" = 0
psql -X -v ON_ERROR_STOP=1 -c 'CREATE TABLE bunyan.restore_probe (v bunyan.amount); INSERT INTO bunyan.restore_probe VALUES (9007199254740993.00000000000000000001230)'
pg_dump -Fc -f "$base/snapshot.dump"
pg_restore --single-transaction --exit-on-error -d restored "$base/snapshot.dump"
test "$(psql -XAt -d restored -c 'SELECT v FROM bunyan.restore_probe')" = '9007199254740993.00000000000000000001230'
echo 'Exact value verified after restore'
PGDATABASE=restored migrate
for target in isolated restored; do
  PGDATABASE=$target node --test packages/database/test/integration.ts
done
psql -X -v ON_ERROR_STOP=1 -c "UPDATE bunyan_meta.migrations SET sha256='changed'"
if migrate; then echo 'Unexpected success after checksum change'; exit 1; fi
echo 'Checksum drift rejected as expected'
