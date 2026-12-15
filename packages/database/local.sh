#!/usr/bin/env bash
# Single-developer database. Never connects to a configured remote host.
set -euo pipefail
cd "$(dirname "$0")/../.."
source packages/database/tools.sh
umask 077
root="$PWD/.tools/pgdata"
export PGHOST="$root" PGDATABASE=bunyan_dev PGUSER=bunyan_migrator PGPORT=5432
start(){
  if ! pg_ctl -D "$root/data" status >/dev/null; then
    pg_ctl -D "$root/data" -l "$root/server.log" -o "-k '$root' -c listen_addresses=''" -w start
  fi
}
case "${1:-}" in
  up)
    if [[ ! -e "$root" ]]; then
      mkdir -p "$root"
      initdb -D "$root/data" --encoding=UTF8 --locale=C --auth-local=peer --auth-host=reject >/dev/null
      # Only the OS account owning this private cluster can use either local role.
      printf 'local bunyan_dev bunyan_migrator,bunyan_app peer map=developer\n' > "$root/data/pg_hba.conf"
      printf 'local all all peer\n' >> "$root/data/pg_hba.conf"
      printf 'developer %s bunyan_migrator\ndeveloper %s bunyan_app\n' "$(id -un)" "$(id -un)" >> "$root/data/pg_ident.conf"
      start
      psql -X -v ON_ERROR_STOP=1 -U "$(id -un)" -d postgres <<'SQL'
CREATE ROLE bunyan_runtime NOLOGIN;
CREATE ROLE bunyan_migrator LOGIN;
CREATE ROLE bunyan_app LOGIN IN ROLE bunyan_runtime;
CREATE DATABASE bunyan_dev OWNER bunyan_migrator;
SQL
    else
      start
    fi
    node packages/database/src/migrate.ts
    psql -X -v ON_ERROR_STOP=1 -U bunyan_app -c 'SELECT current_user, current_database(), bunyan.tenant_id() IS NULL AS unscoped'
    ;;
  down) pg_ctl -D "$root/data" -m fast -w stop ;;
  *) echo 'Expected up or down' >&2; exit 1 ;;
esac
