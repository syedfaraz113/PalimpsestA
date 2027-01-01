#!/usr/bin/env bash
set -euo pipefail
: "${IMAGE:?provide an immutable image reference}"
: "${RELEASE_DIR:?private path on release host}"
mkdir -p "$RELEASE_DIR"
cp "$RELEASE_DIR/.env" .env
previous=$(cat "$RELEASE_DIR/active" 2>/dev/null || true)
launch() {
  IMAGE="$1" docker compose -p palimpsest up -d --no-build --wait --wait-timeout 150 || return 1
  docker compose -p palimpsest exec -T edge nginx -s reload || return 1
  curl -fsS --retry 5 --retry-connrefused http://127.0.0.1:8080/health || return 1
  expected=$(docker inspect --format='{{range .Config.Env}}{{println .}}{{end}}' "$1" | sed -n "s/^RELEASE=//p")
  test -n "$expected" && curl -fsS http://127.0.0.1:8080/health | grep -F "$expected" || return 1
  BASE_URL=http://127.0.0.1:8080 node --env-file=.env scripts/rehearsal.cjs || return 1
}
docker compose -p palimpsest up -d --wait db
for migration in ops/schema.sql ops/002.sql; do docker compose -p palimpsest exec -T db psql -v ON_ERROR_STOP=1 -U evidence -d evidence < "$migration"; done
docker pull "$IMAGE"
if launch "$IMAGE"; then
  printf '%s\n' "$IMAGE" > "$RELEASE_DIR/active"
else
  if [ -n "$previous" ]; then launch "$previous"; fi
  exit 1
fi
