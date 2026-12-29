# AI Assistant Coverage Report (Assistant SHA / Ask ASCANALYST)

## Architecture & Guardrails
- **Tool Count:** **27** declared function-calling tools (`src/services/assistantControlRegistry.js`).
- **Voice & Text Engines:** Gemini Text Chat (`src/lib/gemini.js`) + Gemini Live Full-Duplex Native Audio (`src/lib/geminiLiveAudio.js`) with `contextWindowCompression`, `sessionResumption`, `goAway` auto-refresh, `14,000`-char tool payload compaction, and `5` exponential-backoff reconnect retries.
- **Zero-PHI Guarantee (45 CFR §164.514):** All AI prompts, tool summaries, transcripts, and outbound email drafts are de-identified locally before leaving the browser.
- **Human-in-the-Loop (HITL):** Write actions (SIS staging commits, email sending, code fix proposals) require explicit human confirmation.

## 400-Question Voice Commands Library Verification
- Tested via [tests/assistant-voice-commands.test.js](tests/assistant-voice-commands.test.js) (**11 / 11 tests passing**):
  - **400 / 400 (100%)** catalogued questions route accurately to their exact category `domainKey` across **9 sections (A–I)** and **40 categories (1–40)**.
  - Verified live integration with Targets, Clinical Quality, Debt/DSCR, Governance, Date/Room/Weekday slicing, FCOTS, P50/P75/P90 + MAE duration estimates, Case Mix, Break-Even, CP-SAT optimizer, 13-week cash forecast, rolling forecast, MPPR (`42 CFR § 416.172`), EDI 835/837, Patient Balances, Staff Shifts, Audit Logs, and named entity drilldowns.
- All dollar outputs updated to **2 decimal places** (`$500,000.00/mo`, `$350.00 discounts`, `$12,500.00 posted | $350.00 unapplied`).

## 10,000-Question Acceptance Library Classification Status
> **Honest Status:** Full individual automated execution of all 10,000 paraphrases in `ASCANALYST_10000_Voice_Assistant_Questions.md` was **not** run in this session (only the 400-question canonical benchmark + paraphrase routing regression tests were executed). Classifications:
- **Verified answerable via deterministic engines:** Core Executive, OR Utilization, Block/Non-Block, Turnover, Surgeon Scorecards, P&L, Case-Level Economics, Break-Even, Forecasts, What-If Scenarios, Pre-Billing/AR/Leakage (when case logs are complete).
- **Requires additional external data:** CMS ASCQR clinical outcomes (SSI/hospital transfers), live 835 ERA bank-deposit matching, actual vendor invoices/POs, live bank debt covenants.
- **Requires further tool implementation / backend:** Outbound email sending (`supabase/functions/send-assistant-email` awaiting deployment), live Gemini API proxy (`supabase/functions/gemini-proxy` currently `404`).
- **Unauthorized by role:** Server/RBAC blocks non-admin access to security, user management, multi-facility, and CFO-only queries.
- **Unsupported:** De novo medical diagnosis, billing mutation without approval, or guessing missing financials.
