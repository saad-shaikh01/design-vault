#!/bin/sh
# Container entrypoint. Refuses to start without a strong password, optionally seeds demo data into an
# empty database (STUDIO_SEED_COUNT=25), then runs the given command.
set -eu
if [ "${STUDIO_ALLOW_NO_PASSWORD:-0}" != "1" ]; then
  if [ "${#STUDIO_PASSWORD}" -lt 16 ]; then
    echo "STUDIO_PASSWORD must be set to 16 or more characters (see .env.example)." >&2
    exit 1
  fi
  case "${STUDIO_PASSWORD}" in
    change-me*) echo "STUDIO_PASSWORD is still the placeholder from .env.example. Set your own." >&2; exit 1 ;;
  esac
fi
mkdir -p "${STUDIO_DIR:-/data}"
if [ "${STUDIO_SEED_COUNT:-0}" -gt 0 ] && [ ! -f "${STUDIO_DIR:-/data}/studio.sqlite" ] && [ "${STUDIO_ROLE:-web}" = "web" ]; then
  echo "Seeding ${STUDIO_SEED_COUNT} demo leads into an empty database."
  npx tsx scripts/studio/seed.ts --count "${STUDIO_SEED_COUNT}"
fi
exec "$@"
