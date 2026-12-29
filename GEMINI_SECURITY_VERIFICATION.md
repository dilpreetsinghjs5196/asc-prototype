# Gemini AI Security Verification

> Verified directly against live code and production `dist/` assets on branch `feat/enterprise-ux-presentation-redesign` (commit base `80d77d649abb85ba2746950db2dabd6950a9fdc4`).

## 1. Production Bundle Secret Verification
Scanned all **223** emitted JavaScript chunks under `dist/assets/` for credential signatures:
- **Google `AIza...` API key in `dist/`:** **`false` (NOT present in production bundle)**
- **`service_role` key in `dist/`:** **`false` (NOT present)**
- **JWT in `dist/assets/env-*.js`:** `1` JWT detected — decoded `role` claim is **`anon`** (public client key for `isutllqthmakvwgduaos`), `iss: "supabase"`.
- **Note:** Property identifier `VITE_GEMINI_API_KEY` remains referenced in `src/lib/gemini.js:62` for local dev fallback when `import.meta.env.VITE_GEMINI_API_KEY` is supplied. **Never set `VITE_GEMINI_API_KEY` in staging or production build environments.**

## 2. Server-Side Proxy Hardening (`supabase/functions/gemini-proxy/index.ts`)
Verified and hardened during Phase 2:
| Control | Status | Implementation |
|---|---|---|
| Bearer JWT Authentication | ✅ Implemented | `supabaseCaller.auth.getUser()` rejects unauthenticated requests (`401`) |
| Mandatory Facility Scoping | ✅ **Fixed (Phase 2)** | Removed silent Naples fallback (`00000000-...-0002`); missing `facilityId` now returns HTTP `400` |
| Tenant Membership Check | ✅ Implemented | Queries `facility_memberships` (`user_id`, `facility_id`, `is_active = true`) via admin client; rejects unauthorized tenants (`403`) |
| Per-User Rate Limiting | ✅ **Added (Phase 2)** | In-memory sliding window (`25 req / min / user`, HTTP `429`) |
| Payload Validation & Limits | ✅ Implemented | `MAX_PROMPT_CHARS = 32,000`, `MAX_CONTEXT_CHARS = 64,000`, last `10` history turns |
| Zero-PHI Redaction | ✅ Implemented | Client-side `deidentifyTextForAI()` + server-side `redactPhiText()` (SSN, phone, email, MRN, DOB) |
| Sensitive Log Prevention | ✅ **Fixed (Phase 2)** | Removed raw upstream error body logging; emits metadata-only JSON audit event (`facility_id`, `user_id`, `role`, `mode`, `prompt_chars`, `ts`) |
| Secret Storage | ✅ Server Env Only | Reads `Deno.env.get("GEMINI_API_KEY")` — never returned to client |

## 3. Companion Edge Function Fix (`supabase/functions/send-assistant-email/index.ts`)
- **Critical bug fixed in Phase 2:** Previously queried `facility_memberships.status = 'active'`, which does **not** exist in [001_multi_tenancy_core.sql](supabase/migrations/001_multi_tenancy_core.sql) (real column is **`is_active BOOLEAN`**). Updated to `.select('id, role, is_active').eq('is_active', true)` so authorized users are no longer falsely rejected with `403`.

## 4. Remaining External / Architectural Gaps
1. **Live Voice WebSocket (`src/lib/geminiLiveAudio.js:445`):** Currently opens `wss://generativelanguage.googleapis.com/...` directly from browser when a dev key exists. For production Live Voice without any client key, deploy a short-lived ephemeral token issuer or authenticated WebSocket relay Edge Function.
2. **Function-Calling Through Proxy (`src/lib/gemini.js:257`):** When tools are enabled with a local dev key, text chat skips `gemini-proxy`. Extend `gemini-proxy` to forward tool declarations & responses before enabling server-only tool execution in production.
3. **CORS Restriction:** Set `ALLOWED_ORIGINS` in Supabase Function secrets to the exact staging/production origins (prevents fallback `*`).
4. **Key Rotation (User-Coordinated — Not Executed Automatically):**
   - Generate a new Gemini API key in Google AI Studio / GCP Console restricted to the Generative Language API.
   - Store in Supabase Vault / Edge Function secrets: `supabase secrets set GEMINI_API_KEY="<new-key>" ALLOWED_ORIGINS="https://<your-domain>"`.
   - Deploy: `supabase functions deploy gemini-proxy` and `supabase functions deploy send-assistant-email`.
   - Revoke the previously exposed key after smoke-testing both functions.
   - Keep `VITE_GEMINI_API_KEY` absent from CI/CD and `.env.production`.

## 5. XSS / Prompt-Injection Rendering Check
- [src/components/AIAnalystView.jsx](src/components/AIAnalystView.jsx#L31-L44): `formatSafeMarkdownLine()` strictly escapes `&`, `<`, `>`, `"`, `'` **before** converting `**bold**` and `` `code` `` — blocks HTML/script injection from LLM outputs.
- [src/components/Settings.jsx](src/components/Settings.jsx#L342-L349): Replaced `el.innerHTML` interpolation of table names with safe DOM nodes (`textContent` + `createElement('b')`).
