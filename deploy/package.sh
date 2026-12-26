#!/usr/bin/env bash
# Build only committed source and package only the files required on the host.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
revision=$(git rev-parse HEAD)
mkdir -p .local
archive="$PWD/.local/krikbuzz-$revision.tar.gz"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
git archive "$revision" | tar -x -C "$work"
(
  cd "$work"
  pnpm install --frozen-lockfile
  pnpm build
  tar -czf "$archive" .dockerignore Dockerfile compose.production.yaml \
    .env.production.example deploy/Caddyfile deploy/init.sql \
    package.json pnpm-lock.yaml pnpm-workspace.yaml \
    client/package.json client/dist server/package.json server/dist server/migrations
)
sha256sum "$archive"
