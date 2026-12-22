#!/usr/bin/env bash
# Checks a running server over HTTP only: scripts/smoke.sh http://localhost:3000
# The server needs REVIEW_EMAIL=review@example.com and REVIEW_CODE=123456.
set -euo pipefail

base="${1:-http://localhost:3000}"
cookies="$(mktemp)"
trap 'rm -f "$cookies"' EXIT

get() {
  curl -fsS -b "$cookies" "$base$1"
}
post() {
  curl -fsS -b "$cookies" -c "$cookies" -H "Origin: $base" -H "Content-Type: application/json" \
    -d "$2" "$base$1"
}
# has <what> <expected text> <response>
has() {
  if [[ "$3" != *"$2"* ]]; then
    echo "Failed: $1: ${3:0:500}" >&2
    exit 1
  fi
  echo "ok  $1"
}

# The web server is up before the API, which migrates the database first.
curl -fsS --retry 30 --retry-delay 1 --retry-all-errors -o /dev/null "$base/api/auth/get-session"

page="$(get /ru)"
has "a server-rendered page" "<html" "$page"
script="$(grep -oE '/_next/static/[^"]+\.js' <<<"$page" | head -n1)"
has "a script of the page" "" "$(get "$script")"
has "the database" '"result"' "$(get /trpc/songs.list)"
has "search" '"result"' "$(get '/trpc/search.query?input=%7B%22json%22%3A%7B%22q%22%3A%22a%22%7D%7D')"
has "an email code" "true" \
  "$(post /api/auth/email-otp/send-verification-otp '{"email":"review@example.com","type":"sign-in"}')"
has "sign-in" '"user"' \
  "$(post /api/auth/sign-in/email-otp '{"email":"review@example.com","otp":"123456"}')"
has "a query with the session" '"result"' "$(get /trpc/library.saved)"

if [[ -n "${MOBILE_BUNDLE:-}" ]]; then
  has "the mobile bundle" '"version"' "$(get /mobile/update.json)"
fi
