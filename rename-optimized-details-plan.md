# Rename `Gemini Deep Dive` → `Give me optimized details` & Remove `Copy Brief`

**Status:** Phase 1 Complete — Awaiting User Approval (`Y/N`) before editing any code  
**Branch:** `feat/enterprise-ux-presentation-redesign`  
**Audit Source:** Phase 1 `UI Label & Copy Brief Explorer` (`research` subagent)

---

## Scope

`ModuleOverviewAnalysisView.jsx` is the single shared component mounted across **all 12 module analysis pages** (11 files). The only other **`Copy Brief`** button in the entire app is inside **Assistant SHA's Email Draft Card** (`Chatbot.jsx`, visible on every page).

## Phase 2 Implementation Tracks (Parallel After Approval)

### Track A — Shared Module Analysis View (`frontend-specialist`)
- **File:** `src/components/ModuleOverviewAnalysisView.jsx`
  1. **Line 291:** Rename button `'Generate Gemini Deep Dive'` → **`'Give me optimized details'`** and `'Refresh Gemini Deep Dive'` → **`'Refresh optimized details'`**.
  2. **Line 366:** Rename heading `'Gemini Executive Deep Dive (Grounded in Verified Metrics)'` → **`'Optimized Details (Grounded in Verified Metrics)'`**.
  3. **Line 373:** Update loading message to `'Generating optimized details...'`.
  4. **Lines 293–296, 241–250, 168, 27–53, 10:** Remove **`Copy Brief`** button, `handleCopyBrief`, `copiedNotice` state, `buildMarkdownBrief` helper, and dead `Copy` import from `lucide-react`.

### Track B — Assistant SHA Email Draft `Copy Brief` Cleanup (`backend-specialist` / `frontend-specialist`)
- **Files:** `src/components/Chatbot.jsx`, `src/services/assistantEmailService.js`, `src/services/assistantControlRegistry.js`
  1. **`Chatbot.jsx`:** Remove **`Copy Brief`** button (`3441–3446`) and `handleCopyEmailBrief` (`558–566`). Update truncation hint (`3415`) to direct users to `Send Email` or copying from the box above. *(Keep `Copy` / `Check` imports since `Copy Fix Brief` on dev fix-proposal cards still uses them.)*
  2. **`assistantEmailService.js`:** Update `Copy Brief` references at lines `9, 71, 188, 211, 225` so fallback/error text only points to `Send Email` / `Open Mail App`.
  3. **`assistantControlRegistry.js`:** Update `draft_assistant_email` tool description (`976`) and summary (`2883`) to match actual buttons (`Send Email` / `Open Mail App`).

### Track C — Regression & Static Verification (`test-engineer`)
- Verify zero remaining UI `"Gemini Deep Dive"` / `"Copy Brief"` labels across `src/` (except `Copy Fix Brief` if kept).
- Run `tests/module-overview-analysis.test.js`, `tests/assistant-upgrades.test.js`, `tests/assistant-optimization.test.js`.
- Run ESLint on all 4 modified files, `python .agents/skills/vulnerability-scanner/scripts/security_scan.py .`, and `npm run build`.

## Preserved / Out of Scope
- Internal identifiers (`buildGeminiDeepDivePrompt`, `handleRunGeminiDeepDive`, `.moa-gemini-*` CSS) stay unchanged to avoid unnecessary churn.
- Separate **`Copy Fix Brief`** button on Assistant SHA's dev fix-proposal card (`Chatbot.jsx:3491–3498`) is kept unless you'd like it removed too.
- Unrelated clipboard buttons (`Copy Command`, etc.) remain untouched.
