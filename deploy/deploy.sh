#!/usr/bin/env bash
# Deploys a git commit on the server. Run on the server, from the repository folder:
#   deploy/deploy.sh            # the latest commit of origin/main
#   deploy/deploy.sh <commit>   # a specific commit
# See docs/runbook.md. Nothing here prints secrets.
set -euo pipefail

cd "$(dirname "$0")/.."
COMPOSE=(docker compose -f deploy/docker-compose.yml --env-file deploy/.env)

git fetch --quiet origin
TARGET="${1:-origin/main}"
RELEASE="$(git rev-parse --short=12 "$TARGET")"
CURRENT="$(grep -E '^RELEASE=' deploy/.env | cut -d= -f2 || true)"

echo "Deploying $RELEASE (now running: ${CURRENT:-nothing})"
git checkout --quiet --detach "$RELEASE"

mkdir -p deploy/secrets  # or Docker would create it, owned by root

# Build the new images while the old ones keep serving.
RELEASE="$RELEASE" "${COMPOSE[@]}" build api site web

# Back up before migrations, so a bad migration can be undone by a restore.
if [ -n "$CURRENT" ]; then
  RELEASE="$CURRENT" "${COMPOSE[@]}" exec -T api python manage.py backup_database
fi

# Run migrations with the new image, then switch every service to it.
RELEASE="$RELEASE" "${COMPOSE[@]}" run --rm api python manage.py migrate --noinput
sed -i.bak -E "s/^RELEASE=.*/RELEASE=$RELEASE/" deploy/.env
if [ -n "$CURRENT" ]; then
  sed -i.bak -E "s/^PREVIOUS_RELEASE=.*//" deploy/.env
  echo "PREVIOUS_RELEASE=$CURRENT" >> deploy/.env
fi
rm -f deploy/.env.bak
"${COMPOSE[@]}" up -d --remove-orphans

# Wait for the API to answer.
for _ in $(seq 1 30); do
  if "${COMPOSE[@]}" exec -T api curl -fsS http://localhost:8000/health > /dev/null 2>&1; then
    echo "Release $RELEASE is live."
    exit 0
  fi
  sleep 2
done
echo "The API did not become healthy. Check: docker compose -f deploy/docker-compose.yml logs api" >&2
echo "To go back: deploy/rollback.sh" >&2
exit 1
