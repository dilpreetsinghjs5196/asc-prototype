#!/usr/bin/env bash
# Isolated SYNTHETIC test backend on a local Supabase Docker stack.
# Requires: Docker (running) and Supabase CLI >= 1.200. No cloud credentials, no production access.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

command -v docker >/dev/null || { echo "BLOCKED: Docker not installed (https://docs.docker.com/get-docker/)"; exit 2; }
docker info >/dev/null 2>&1 || { echo "BLOCKED: Docker daemon not running"; exit 2; }
SUPA="supabase"; command -v supabase >/dev/null || SUPA="npx --yes supabase@latest"
if [ -f .env.test.local ] && grep -q '^VITE_SUPABASE_URL=' .env.test.local && ! grep -qE '^VITE_SUPABASE_URL=http://(127\.0\.0\.1|localhost)' .env.test.local; then
  echo "REFUSED: .env.test.local points at a non-local Supabase URL. This script only builds a local synthetic stack."; exit 3
fi

node scripts/test-backend/generate-synthetic-seed.mjs
node scripts/test-backend/stage-cli-workdir.mjs
$SUPA start --workdir .supabase-test
$SUPA db reset --workdir .supabase-test   # applies staged migrations + synthetic seed

# Local-only sign-in passwords for the synthetic users (documented in STAGING_ENVIRONMENT_SETUP.md).
DB_CONTAINER="supabase_db_ascanalyst-synthetic-test"
docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
SET app.seed_local_passwords = 'on';
UPDATE auth.users SET encrypted_password = extensions.crypt('LocalSynthetic-ChangeMe-2026', extensions.gen_salt('bf')),
  email_confirmed_at = COALESCE(email_confirmed_at, now()), aud = 'authenticated', role = 'authenticated',
  instance_id = '00000000-0000-0000-0000-000000000000'
WHERE email LIKE '%@synthetic.test';
SQL

ANON=$($SUPA status --workdir .supabase-test -o env | sed -n 's/^ANON_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')
{
  echo "VITE_SUPABASE_URL=http://127.0.0.1:54321"
  echo "VITE_SUPABASE_ANON_KEY=$ANON"
  echo "VITE_ENABLE_DEMO_AUTH=false"
  echo "VITE_ENABLE_PHI_EXPORTS=false"
  echo "VITE_ENABLE_SQL_EXPORT=false"
  echo "ASC_TEST_BACKEND_DATA=synthetic"
} > .env.test.local
node scripts/test-backend/verify-isolation.mjs .env.test.local
node scripts/test-backend/smoke-rest.mjs .env.test.local
$SUPA functions serve --workdir .supabase-test --env-file .env.test.local >/dev/null 2>&1 &
echo "Ready. Run: npx vite --mode test   (users: *@synthetic.test; see docs/reporting-remediation-phase1d/STAGING_SETUP_INSTRUCTIONS.md)"
