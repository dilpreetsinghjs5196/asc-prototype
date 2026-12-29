# ASCANALYST Local Playwright Chrome Agent (Option 2)

A self-contained local companion that lets **Assistant SHA** (and Windows Task Scheduler) inspect date-wise **SIS Complete** schedules using your own persistent Google Chrome profile — with **zero password storage** and **zero MFA/CAPTCHA bypass**.

## 1. Setup (Windows)

```powershell
cd "d:\asc-prototype (2)\asc-prototype\scripts\sis-chrome-agent"
Copy-Item config.example.json config.json
npm install playwright
npx playwright install chromium
```

Edit `config.json`:
- Set `sisOrigin` to your exact tenant origin (`https://YOUR-TENANT.siscomplete.cloud`).
- Set `facilityName`, `facilityId`, and `connectorId`.
- Leave `host` as `"127.0.0.1"`.

Set a local bearer token (never commit it):

```powershell
$env:SIS_AGENT_TOKEN = (node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
```

## 2. One-Time Manual Login (Creates Persistent Profile)

```powershell
node cli.mjs login --config config.json
```

Sign in manually to SIS Complete in the opened Chrome window (complete MFA/SSO/CAPTCHA yourself). Once the Schedule Grid is visible, press `ENTER` in PowerShell to save the profile.

## 3. Start Local Bridge Server for Assistant SHA

```powershell
node cli.mjs serve --config config.json
```

The bridge listens strictly on `http://127.0.0.1:47821` with:
- Exact `Origin` allowlist check (no `*`)
- Timing-safe Bearer token check (`SIS_AGENT_TOKEN`)
- 64 KB body limit & single-flight mutex
- Endpoints: `GET /health`, `POST /api/sis/open-date`, `POST /api/sis/check-date`, `POST /api/sis/capture-tracker`

## 4. On-Demand or Nightly CLI Check (Windows Task Scheduler)

```powershell
# Schedule grid date range
node cli.mjs check --config config.json --start 2026-12-21 --end 2026-12-21

# Automated left-sidebar tracker capture (paginated, read-only)
node cli.mjs tracker --name financial_clearance --pages 5 --config config.json
```

Outputs a SHA-256 sealed `6.0-batch` (`PARTIAL_UNCERTIFIED`) JSON envelope into `./output/`.

To schedule nightly on Windows Task Scheduler:
- Program/script: `node.exe`
- Arguments: `"d:\asc-prototype (2)\asc-prototype\scripts\sis-chrome-agent\cli.mjs" check --config "d:\asc-prototype (2)\asc-prototype\scripts\sis-chrome-agent\config.json"`
- Start in: `d:\asc-prototype (2)\asc-prototype\scripts\sis-chrome-agent`

> Note: Never run unattended credential injection or CAPTCHA solving. If SIS expires the session, `cli.mjs check` exits with code `2` (`authRequired: true`) — re-run `node cli.mjs login` to refresh the Chrome profile.
