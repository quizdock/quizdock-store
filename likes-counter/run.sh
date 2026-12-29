#!/bin/sh
# The public store's likes counter, handled with wrangler in a container: the host needs
# Docker only. CLOUDFLARE_API_TOKEN (and CLOUDFLARE_ACCOUNT_ID) from the environment, else
# the token from .cloudflare-token beside this script, never committed.
#   likes-counter/run.sh test
#   likes-counter/run.sh d1 migrations apply quizdock-store-likes --remote
#   likes-counter/run.sh deploy
# Erase the likes of a quiz on one day:
#   likes-counter/run.sh d1 execute quizdock-store-likes --remote \
#     --command "DELETE FROM likes WHERE quiz = '<id>' AND day = '<YYYY-MM-DD>'"
set -eu
here=$(cd "$(dirname "$0")" && pwd)
if [ "${1:-}" = test ]; then
  exec docker run --rm -v "$here:/w:ro" -w /w node:24 npm test
fi
if [ -z "${CLOUDFLARE_API_TOKEN:-}" ] && [ -f "$here/.cloudflare-token" ]; then
  CLOUDFLARE_API_TOKEN=$(tr -d '[:space:]' < "$here/.cloudflare-token")
  export CLOUDFLARE_API_TOKEN
fi
tty=-i
[ -t 0 ] && tty=-it
exec docker run --rm $tty -v "$here:/w" -w /w -v quizdock-wrangler:/root/.npm \
  -e CLOUDFLARE_API_TOKEN -e CLOUDFLARE_ACCOUNT_ID -e WRANGLER_SEND_METRICS=false \
  node:24 npx --yes wrangler@4 "$@"
