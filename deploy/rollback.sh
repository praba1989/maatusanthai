#!/usr/bin/env bash
# Switches back to the release that ran before the last deploy. Its images are still on the server.
# Migrations are not undone: our migrations only add, so older code keeps working.
# If a migration did break data, restore the backup taken just before it (docs/runbook.md).
set -euo pipefail

cd "$(dirname "$0")/.."
COMPOSE=(docker compose -f deploy/docker-compose.yml --env-file deploy/.env)

PREVIOUS="$(grep -E '^PREVIOUS_RELEASE=' deploy/.env | tail -1 | cut -d= -f2 || true)"
CURRENT="$(grep -E '^RELEASE=' deploy/.env | cut -d= -f2)"
if [ -z "$PREVIOUS" ]; then
  echo "No previous release is recorded in deploy/.env" >&2
  exit 1
fi

echo "Rolling back from $CURRENT to $PREVIOUS"
sed -i.bak -E "s/^RELEASE=.*/RELEASE=$PREVIOUS/; s/^PREVIOUS_RELEASE=.*/PREVIOUS_RELEASE=$CURRENT/" deploy/.env
rm -f deploy/.env.bak
git checkout --quiet --detach "$PREVIOUS"
"${COMPOSE[@]}" up -d --remove-orphans
echo "Now running $PREVIOUS"
