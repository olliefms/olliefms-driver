#!/usr/bin/env bash
# Starts an olliefms-server from source for the end-to-end tests, with an owner
# to sign in as and this app registered.
#   SERVER_DIR    a checkout of olliefms-server with its packages installed
#   DATABASE_URL  an empty Postgres database with pgvector
set -euo pipefail
: "${SERVER_DIR:=../olliefms-server}" "${DATABASE_URL:=postgres://olliefms:olliefms@localhost:5432/olliefms}"
work=$(mktemp -d)
printf 'driver-e2e-owner' > "$work/password"
chmod 600 "$work/password"
cat > "$work/clients.json" <<'J'
{
  "clients": [
    {
      "clientId": "olliefms-driver",
      "name": "OllieFMS Driver",
      "authMethod": "none",
      "redirectUris": ["http://localhost:5173/callback", "http://localhost:4173/callback"],
      "postLogoutRedirectUris": ["http://localhost:5173/", "http://localhost:4173/"],
      "firstParty": true
    }
  ]
}
J
cd "$SERVER_DIR"
export DATABASE_URL PORT=3000 PUBLIC_BASE_URL=http://localhost:3000 RP_ID=localhost RATE_LIMIT=off
export AUTH_SECRET=end-to-end-tests-only-end-to-end-tests-only BLOB_DIR="$work/blobs"
export CORS_ORIGINS=http://localhost:5173,http://localhost:4173
export VAPID_SUBJECT=https://example.com
export IDP_CLIENTS_FILE="$work/clients.json"
export IDP_BOOTSTRAP_OWNER_USERNAME=owner IDP_BOOTSTRAP_OWNER_PASSWORD_FILE="$work/password"
exec node --import tsx src/index.ts
