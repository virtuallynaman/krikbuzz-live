#!/usr/bin/env bash
set -euo pipefail
pnpm --filter @krikbuzz/server build
compose=(docker compose)
if ! docker compose version >/dev/null 2>&1 && [[ -x .local/docker-compose ]]; then
  compose=(.local/docker-compose)
fi
# Never target the development or production database.
export COMPOSE_PROJECT_NAME="krikbuzz_test_$(openssl rand -hex 8)"
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
export POSTGRES_PORT=0
trap '"${compose[@]}" down -v' EXIT
"${compose[@]}" up --wait -d db
address=$("${compose[@]}" port db 5432)
export TEST_DATABASE_URL="postgresql://krikbuzz:$POSTGRES_PASSWORD@$address/krikbuzz"
if [[ "${1:-}" == "--live-ai" ]]; then
  node tests/live-ai.ts "$@"
  exit
fi
"${compose[@]}" exec -T db createdb -U krikbuzz features
export TEST_FEATURES_URL="postgresql://krikbuzz:$POSTGRES_PASSWORD@$address/features"
"${compose[@]}" exec -T db createdb -U krikbuzz social
export TEST_SOCIAL_URL="postgresql://krikbuzz:$POSTGRES_PASSWORD@$address/social"
if [[ "${1:-}" == "social" ]]; then
  pnpm exec vitest run --reporter=verbose tests/social.test.ts
elif [[ "${1:-}" == "features" ]]; then
  pnpm exec vitest run --reporter=verbose tests/features.test.ts
else
  pnpm exec vitest run --reporter=verbose tests/features.test.ts tests/matches.test.ts tests/social.test.ts
fi
