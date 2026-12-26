#!/usr/bin/env bash
# Local, disposable HTTPS rehearsal. No provider requests or public certificates.
set -euo pipefail
umask 077
pnpm build
docker build --target web -t kb6-web .
docker build --target api -t kb6-api .
compose=(docker compose)
if ! docker compose version >/dev/null 2>&1 && [[ -x .local/docker-compose ]]; then
  compose=(.local/docker-compose)
fi
export SITE_HOST=localhost CLOUDFLARE_ACCOUNT_ID=disabled CLOUDFLARE_API_TOKEN=disabled CLOUDFLARE_FREE_CONFIRMED=false
export POSTGRES_PASSWORD="$(openssl rand -hex 32)" APP_DB_PASSWORD="$(openssl rand -hex 32)" JWT_SECRET="$(openssl rand -hex 32)"
project="krikbuzz_rehearsal_$(openssl rand -hex 8)"
stack() {
  "${compose[@]}" --env-file /dev/null -p "$project" -f compose.production.yaml -f deploy/rehearsal.yaml "$@"
}
work=$(mktemp -d)
cleanup() {
  stack down -v
  rm -f "$work/root.crt" "$work/backup.dump"
  rmdir "$work"
}
trap cleanup EXIT
start() {
  stack up -d --wait --no-build --wait-timeout 90
  port=$(stack port web 443)
  origin="https://localhost:${port##*:}"
}
sql() {
  stack exec -T db psql -XAt -v ON_ERROR_STOP=1 -U postgres -d "${2:-krikbuzz}" -c "$1"
}
migration_count=$(find server/migrations -name "*.sql" | wc -l)
stack config -q
start
stack exec -T web cat /data/caddy/pki/authorities/local/root.crt > "$work/root.crt"
export NODE_EXTRA_CA_CERTS="$work/root.crt"
curl -fsS --cacert "$work/root.crt" "$origin/" | grep -q "Krikbuzz Live"
[[ "$(sql "SELECT rolsuper OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname='krikbuzz'")" == f ]]
[[ "$(sql "SELECT count(*) FROM migrations")" -eq "$migration_count" ]]
# Changing forwarded headers must not reset the limit on this connection source.
for remaining in 29 28; do
  headers=$(curl -sS --cacert "$work/root.crt" -D - -o /dev/null -X POST \
    -H "X-Forwarded-For: 192.0.2.$remaining" "$origin/api/auth/login")
  grep -qi "^ratelimit-remaining: $remaining" <<<"$headers"
  grep -qi '^content-security-policy:' <<<"$headers"
done
node tests/verify-stream.ts "$origin"
stack exec -T db pg_dump -U postgres -Fc krikbuzz > "$work/backup.dump"
stack exec -T db createdb -U postgres restored
stack exec -T db pg_restore -U postgres --exit-on-error -d restored < "$work/backup.dump"
[[ "$(sql 'SELECT count(*)=max(seq) AND count(*)>0 FROM balls' restored)" == t ]]
last=$(sql 'SELECT max(seq) FROM balls')
stack down
start
curl -fsS --cacert "$work/root.crt" "$origin/api/ready" | grep -q ready
[[ "$(sql "SELECT max(seq)>$last AND count(*)=max(seq) FROM balls")" == t ]]
[[ "$(sql 'SELECT count(*) FROM migrations')" -eq "$migration_count" ]]
echo "Backup, restore, certificate persistence and sequence continuity passed"
