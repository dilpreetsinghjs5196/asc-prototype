# Isolated SYNTHETIC test backend on a local Supabase Docker stack (Windows PowerShell 5.1+).
# Requires: Docker Desktop (running) and Supabase CLI (scoop install supabase) or npx.
$ErrorActionPreference = 'Stop'
$Root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $Root
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Write-Host 'BLOCKED: Docker Desktop not installed (https://docs.docker.com/desktop/)'; exit 2 }
docker info *> $null; if ($LASTEXITCODE -ne 0) { Write-Host 'BLOCKED: Docker daemon not running'; exit 2 }
$Supa = if (Get-Command supabase -ErrorAction SilentlyContinue) { @('supabase') } else { @('npx', '--yes', 'supabase@latest') }
if (Test-Path .env.test.local) {
  $url = (Select-String -Path .env.test.local -Pattern '^VITE_SUPABASE_URL=(.*)$').Matches.Groups[1].Value
  if ($url -and $url -notmatch '^http://(127\.0\.0\.1|localhost)') { Write-Host 'REFUSED: .env.test.local points at a non-local Supabase URL.'; exit 3 }
}
node scripts/test-backend/generate-synthetic-seed.mjs
node scripts/test-backend/stage-cli-workdir.mjs
& $Supa[0] $Supa[1..($Supa.Length)] start --workdir .supabase-test
& $Supa[0] $Supa[1..($Supa.Length)] db reset --workdir .supabase-test
$sql = @'
UPDATE auth.users SET encrypted_password = extensions.crypt('LocalSynthetic-ChangeMe-2026', extensions.gen_salt('bf')),
  email_confirmed_at = COALESCE(email_confirmed_at, now()), aud = 'authenticated', role = 'authenticated',
  instance_id = '00000000-0000-0000-0000-000000000000'
WHERE email LIKE '%@synthetic.test';
'@
$sql | docker exec -i supabase_db_ascanalyst-synthetic-test psql -U postgres -d postgres -v ON_ERROR_STOP=1
$status = & $Supa[0] $Supa[1..($Supa.Length)] status --workdir .supabase-test -o env
$anon = ($status | Select-String '^ANON_KEY="?([^"]*)"?$').Matches.Groups[1].Value
@(
  'VITE_SUPABASE_URL=http://127.0.0.1:54321', "VITE_SUPABASE_ANON_KEY=$anon", 'VITE_ENABLE_DEMO_AUTH=false',
  'VITE_ENABLE_PHI_EXPORTS=false', 'VITE_ENABLE_SQL_EXPORT=false', 'ASC_TEST_BACKEND_DATA=synthetic'
) | Set-Content -Encoding utf8 .env.test.local
node scripts/test-backend/verify-isolation.mjs .env.test.local; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node scripts/test-backend/smoke-rest.mjs .env.test.local
Write-Host 'Edge Functions: run in a second terminal:  npx supabase functions serve --workdir .supabase-test --env-file .env.test.local'
Write-Host 'Ready. Run: npx vite --mode test'
