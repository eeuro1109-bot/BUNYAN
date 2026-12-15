if [[ -x .tools/postgres/usr/lib/postgresql/17/bin/initdb ]]; then
  export PATH="$PWD/.tools/postgres/usr/lib/postgresql/17/bin:$PATH"
  export LD_LIBRARY_PATH="$PWD/.tools/postgres/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"
elif command -v pg_config >/dev/null; then
  export PATH="$(pg_config --bindir):$PATH"
fi
command -v initdb >/dev/null || { echo 'PostgreSQL 17 server and tools required'; exit 1; }
# Local clusters only. Do not inherit connection targets or credentials.
for key in ${!PG@}; do unset "$key"; done
