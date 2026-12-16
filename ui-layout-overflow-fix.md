# UI Layout, Overflow, Header, DatePicker & Theme Consistency Fix Plan

## Goal
Eliminate horizontal clipping, header control crushing, `DatePicker` stacking/theme defects, fixed-grid overflows, dark-theme contrast gaps, and `fontScale` padding inflation across the main dashboard, `CommandCenter`, `Settings`, Module 11 Surgeon Intelligence views, and global display preferences—while keeping zero prohibited purple/violet/indigo/fuchsia/magenta tokens in all new or modified styles.

---

## Root Causes Verified in Codebase
1. **Header, `DatePicker` & Popover Clipping (`src/App.jsx`, `src/index.css`):**
   - `src/App.jsx:4369` sets inline `style={{ display: 'flex', alignItems: 'center', gap: '12px' }}` on `.header-actions`, overriding `.header-actions` CSS wrapping/alignment rules (`src/index.css:330-339`).
   - `.header-title-area` (`src/index.css:304-311`, `flex: 1; overflow: hidden`) gets crushed toward `0px` on `1280px–1440px` viewports in `Week` mode because `.header-actions` (`flex: 1 1 auto`) holds ~1,270–1,350px of controls with an unwrapped timeframe toggle (`src/App.jsx:4485-4516`) and `flex-shrink: 0` `.week-pill-strip` (`src/index.css:1583-1592`).
   - `tabDataTruthBadge` (`src/App.jsx:4346-4366`) is a direct child of column-flex `.header-title-area` without `alignSelf: 'flex-start'`, stretching across the full column width.
   - `DatePicker` (`src/App.jsx:4534-4561`) renders an external dead `📅` `<span aria-hidden="true">` beside `CustomDateInput` (`src/App.jsx:939-962`, which already has `<CalendarDays />`), and its inline `.react-datepicker-popper` (`z-index: 1`) is painted over by `.page-body` cards/sticky table headers (`z-index: 10`), lacks `[data-theme="dark"]` calendar styles in `src/index.css`, and can be clipped by `.main-content { overflow: hidden }` (`src/index.css:285`) along with `.header-display-popover` (`264px`), `.header-account-dropdown` (`260px`), and the facility switcher dropdown (`280px`).
2. **Dashboard & Profile Grid Horizontal Overflow (`src/index.css`, `src/App.jsx`, `src/components/CommandCenter.jsx`):**
   - `src/index.css` currently has **0 `@media` responsive breakpoints**.
   - `.dashboard-card` (`src/index.css:629-638`) lacks `min-width: 0`.
   - `.card-header` (`src/index.css:644-652`) and `.card-title` (`654-676`) lack `flex-wrap: wrap; gap: 8px; min-width: 0`, causing long `{periodLabel}` titles (e.g., `Week 2 (Dec 7–13, 2026)`) to collide with action links/badges.
   - Fixed inline/CSS grids without `min-width: 0` or responsive breakpoints clip right edges inside `.page-body { overflow-x: hidden }`:
     - `src/index.css:421` (`.kpi-row` `repeat(6, 1fr)`), `src/index.css:622` (`.three-column-row` `repeat(3, 1fr)`).
     - `src/App.jsx`: `475` (`320px 1fr`), `498` (`repeat(3, 1fr)`), `535` (`1.2fr 0.8fr`), `623` (`0.8fr 1.2fr`), `702` (`0.9fr 1.1fr`), `781` (`0.85fr 1.15fr`), `4852` (`1fr 1.4fr`), `5153` (`1.2fr 0.8fr`), `5197` (`1.1fr 1.3fr`), `5344` (`repeat(4, 1fr)`), `5367` (`1.2fr 0.8fr`), `5419/5466/5513` (`1.1fr 1.3fr`), `5931` (`1fr 1fr 1fr`), `5969` (`1fr 1.2fr`), `6118` (`repeat(4, 1fr)`), `6256` (`1.2fr 0.8fr`), plus non-wrapping flex banners at `5249` and `6159`.
     - `src/components/CommandCenter.jsx:636-666`: fixed `height: '220px'` with `width="44%"` PieChart + `width: '56%'` `.custom-legend` (`whiteSpace: 'nowrap'`) clips inside narrow 3-column cards (~276px).
3. **Settings Page Overflow & Contrast (`src/components/Settings.jsx`, `src/components/Management.css`):**
   - `Settings.jsx:436` (`340px 1fr; gap: 2rem`), `<form>` (`495`, missing `minWidth: 0`), `535` (`2fr 1fr 1fr`), `603` (`1fr 1fr`), `965` (non-wrapping theme header), `1008` (`1fr 1fr` color pickers missing `minWidth: 0`), `Management.css:42` (`.setting-container { padding: 2.5rem }` swells to `50px` at `fontScale: 125%`), and `Management.css:61` (`.setting-header` missing `flex-wrap: wrap`).
   - Hardcoded light-only colors in `Settings.jsx:682` (`#e2e8f0`), `715-730` (`#f8fafc` / `#cbd5e1` / `#64748b`), `742` (`#b91c1c`), `816` (`#ecfdf5` / `#065f46`) reduce readability in dark mode.
4. **Module 11 Surgeon Intelligence Views (`SurgeonIntelligenceView.css`, `SurgeonFinancialScorecardView.css`, `SurgeonImplantVarianceView.css`):**
   - Containers add `padding: 24px` inside `.page-body` (`20px` padding), zero `@media` rules exist in any of the 3 files, headers/tabs/card-headers/alerts lack `flex-wrap: wrap`, `.siv-savings-grid` (`minmax(420px, 1fr)`), `.siv-construct-compare` (`1fr auto 1fr`), `.sfs-waterfall-grid` (`minmax(360px, 1fr)`), `.si-radar-grid` (`minmax(320px, 1fr)`), and 4-col modal grids (`repeat(4, 1fr)`) overflow on laptop/tablet widths, and hardcoded `px` font sizes ignore `--app-font-scale`.
5. **Global Brightness Overlay & Font Scale Coupling (`src/utils/displayPreferences.js`, `tests/display-preferences.test.js`):**
   - `.app-brightness-overlay` is currently rendered only inside authenticated `App.jsx:2731-2733`, omitting `LoginPage` (`App.jsx:2676`), `SurgeonPortal` (`App.jsx:2687`), and loading screen (`App.jsx:2696`).
   - **Test-coupling guard:** `tests/display-preferences.test.js:51-63` stubs `document` with only `documentElement` (no `body`/`getElementById`/`createElement`), and `tests/display-preferences.test.js:203` asserts `appSrc.includes('app-brightness-overlay')`. Additionally, `tests/display-preferences.test.js:187-198` asserts that `src/index.css` from `.app-brightness-overlay` onward contains **zero** `purple|violet|indigo|fuchsia|magenta` tokens.

---

## Parallel Phase 2 Implementation Tasks (Non-Overlapping File Ownership)

### Track A — Global Display Preferences & Static Test Sync
**Owner:** Agent A (`frontend-specialist` / `test-specialist`)  
**Owned Files:** `src/utils/displayPreferences.js`, `tests/display-preferences.test.js`
1. **Body-mounted brightness overlay (`src/utils/displayPreferences.js`):**
   - In `applyDisplayPreferencesToDocument(prefs)`, keep setting `root.style.fontSize`, `--app-font-scale`, and `--app-brightness`.
   - Manage `#asc-brightness-overlay` (`className = 'app-brightness-overlay'`, `aria-hidden="true"`) on `document.body`: create/append when `normalized.brightness !== 100`; remove when `100` (if present).
   - Guard DOM node operations with `document.body && typeof document.getElementById === 'function' && typeof document.createElement === 'function'` so minimal SSR/test stubs still pass.
   - Ensure `LoginPage` / `SurgeonPortal` inherit preferences on initial load (invoke `applyDisplayPreferencesToDocument(loadDisplayPreferences())` at startup in `App.jsx` before early returns—coordinated with Track B—or on module import when `typeof document !== 'undefined'`).
2. **Update `tests/display-preferences.test.js`:**
   - Add unit test coverage verifying `#asc-brightness-overlay` is appended to `document.body` when `brightness !== 100` and removed when `brightness === 100`.
   - Update the static check at line `203` (if `<div className="app-brightness-overlay">` is removed from `App.jsx`) to assert `displayPreferences.js` mounts `#asc-brightness-overlay` with class `app-brightness-overlay` while keeping the header control & zero-purple assertions intact.

### Track B — Main Shell CSS, `App.jsx`, and `CommandCenter.jsx`
**Owner:** Agent B (`frontend-specialist`)  
**Owned Files:** `src/index.css`, `src/App.jsx`, `src/components/CommandCenter.jsx`
1. **`src/index.css` — Shell, Header, `DatePicker`, & Responsive Grids:**
   - **Header & Overflow:** Update `.main-content` (`line 279`) from `overflow: hidden` to `overflow-x: clip; overflow-y: visible;` (with `.main-header { position: relative; z-index: 30; }`) so `.header-display-popover`, `.header-account-dropdown`, facility switcher menu, and `.react-datepicker-popper` are never clipped.
   - **Title & Actions:** Update `.header-title-area` (`line 304`) to `flex: 1 1 260px; min-width: 220px; overflow: visible;` (keeping ellipsis truncation on `.header-title` / `.header-subtitle`) and `.header-actions` (`line 330`) to `flex: 1 1 auto; flex-wrap: wrap; justify-content: flex-end; gap: 10px; min-width: 0;`. Add `.header-truth-badge` (`align-self: flex-start; margin-top: 4px;`) and `.timeframe-toggle-group` (`display: inline-flex; flex-wrap: wrap; max-width: 100%;`) + responsive `.week-pill-strip` wrapping.
   - **Viewport-safe Padding (`fontScale: 125%`):** Clamp `.page-body` padding (`clamp(12px, 1.4vw, 20px) clamp(12px, 1.4vw, 20px) 84px`) and `.dashboard-card` (`min-width: 0; padding: clamp(14px, 1.4vw, 20px);`).
   - **Card Headers:** Update `.card-header` (`line 644`) to `flex-wrap: wrap; gap: 8px; min-width: 0;` and `.card-title` / `.card-subtitle-note` (`min-width: 0; overflow-wrap: anywhere; margin-left: 0;` when wrapped).
   - **Responsive Grid Classes + `@media` Breakpoints:**
     - Harden `.kpi-row` (`minmax(0, 1fr)`), add `.kpi-row-4`, `.kpi-row-3`, `.split-grid`, `.split-grid-12-08`, `.split-grid-08-12`, `.split-grid-09-11`, `.split-grid-1-12`, `.donut-split-layout`, `.surgeon-profile-header-card`, `.surgeon-profile-kpi-row`, and `.cc-profitability-body`.
     - Add `@media (max-width: 1440px)`, `@media (max-width: 1200px)`, `@media (max-width: 1024px)`, `@media (max-width: 768px)`, `@media (max-width: 480px)` rules collapsing 6-col/4-col/3-col KPI rows (`6 -> 3 -> 2 -> 1`, `4 -> 2 -> 1`, `3 -> 2 -> 1`), `.three-column-row` (`3 -> 2 -> 1`), all split grids (`-> 1fr`), `.surgeon-profile-header-card` (`320px 1fr -> 1fr`, removing right border divider on stack), and `.header-actions` (`justify-content: flex-start` when wrapped).
   - **`DatePicker` Z-Index & Dark/Light Theme:** Style `.react-datepicker-popper` with `z-index: 1500 !important;` and add complete `[data-theme="light"]` and `[data-theme="dark"]` `.react-datepicker` surface, header, day, month/year dropdown, and navigation styles.
   - **Strict Zero-Purple Guard:** Ensure **zero** occurrences of `purple`, `violet`, `indigo`, `fuchsia`, or `magenta` anywhere in `src/index.css` from `.app-brightness-overlay` (line `1418`) through EOF (enforced by `tests/display-preferences.test.js:196`).
2. **`src/App.jsx` — Header Cleanup & Responsive Grid Classes:**
   - Remove duplicate `<div className="app-brightness-overlay" aria-hidden="true" />` (`lines 2731-2733`) once Track A moves it to `displayPreferences.js` (and ensure `applyDisplayPreferencesToDocument` runs before early `LoginPage`/`SurgeonPortal` returns or at module/effect init).
   - Remove conflicting inline `style={{ display: 'flex', alignItems: 'center', gap: '12px' }}` on `.header-actions` (`line 4369`).
   - Fix `tabDataTruthBadge` (`lines 4346-4366`) with `alignSelf: 'flex-start'`, `marginLeft: 0`, `marginTop: '4px'` (or inline inside a wrapped title/badge flex row).
   - Remove the external dead `📅` `<span ...>📅</span>` at `line 4534`, add `className="timeframe-toggle-group"` at `line 4485`, and add `popperClassName="asc-datepicker-popper"` / `popperModifiers` (`preventOverflow`, `flip`) on `<DatePicker>` (`lines 4535-4561`) so it opens cleanly above `.page-body` cards without viewport clipping.
   - Replace brittle inline `gridTemplateColumns` at `475, 498, 535, 623, 702, 781, 4852, 5153, 5197, 5344, 5367, 5419, 5466, 5513, 5931, 5969, 6118, 6256` with the responsive CSS classes from `src/index.css` and add `flexWrap: 'wrap'` to the Cancellations banner (`6159-6203`) and Executive Insights banner (`5249-5287`).
3. **`src/components/CommandCenter.jsx` — PieChart & `.custom-legend` Responsiveness:**
   - Replace the rigid `width="44%"` + `width: '56%'` fixed `220px` flex row (`lines 636-666`) with a responsive `.cc-profitability-body` layout (`min-width: 0` on both chart and legend containers, wrapping/stacking when narrow) and allow `.legend-item` / `.legend-text` to wrap or truncate cleanly without clipping inside `.three-column-row`.

### Track C — Settings Page & Management Styles
**Owner:** Agent C (`frontend-specialist`)  
**Owned Files:** `src/components/Settings.jsx`, `src/components/Management.css`
1. **`src/components/Management.css`:**
   - Clamp `.setting-container` (`line 42`) padding to `clamp(14px, 1.8vw, 24px)` (`px`/`clamp`, immune to `fontScale: 125%` `rem` explosion).
   - Add `flex-wrap: wrap; gap: 1rem;` to `.setting-header` (`line 61`).
   - Add `.settings-main-layout` (`minmax(280px, 340px) minmax(0, 1fr)` -> `1fr` at `<= 1024px`), `.settings-address-grid` (`2fr 1fr 1fr` -> `1fr` at `<= 768px`), `.settings-two-col-grid` (`repeat(2, minmax(0, 1fr))` -> `1fr` at `<= 768px`), `.settings-theme-grid` (`repeat(2, minmax(0, 1fr))` -> `1fr` at `<= 1024px`), `.settings-color-row` (`display: flex; gap: 0.75rem; align-items: center; min-width: 0;`), and `.form-row` `@media (max-width: 768px)` (`1fr`).
   - Add theme-aware badge/notice utility classes (`.settings-status-badge`, `.settings-status-badge--enabled`, `.settings-status-badge--disabled`, `.settings-readonly-banner`, `.settings-mppr-active-note`) with `[data-theme="dark"]` overrides.
2. **`src/components/Settings.jsx`:**
   - Replace inline grid styles at `436` (`.settings-main-layout`), `535` (`.settings-address-grid`), `603` (`.settings-two-col-grid`), and `1008` (`.settings-theme-grid`), adding `minWidth: 0` on the left preview column (`439`), `<form>` (`495`), and color-picker hex inputs (`1014-1130`).
   - Add `flexWrap: 'wrap', gap: '0.75rem'` to the Theme Configurations header (`line 965`).
   - Replace hardcoded light-mode hexes at `682` (`border: '2px solid var(--border-color)'`), `698-730` (`.settings-status-badge`), `742` (`.settings-readonly-banner`), and `816` (`.settings-mppr-active-note`); update `635` icon tint (`#9333ea` -> `#0284c7`) so `Settings.jsx` stays aligned with the zero-purple clinical palette.

### Track D — Module 11 Surgeon Intelligence CSS & Font Scaling
**Owner:** Agent D (`frontend-specialist`)  
**Owned Files:** `src/components/SurgeonIntelligenceView.css`, `src/components/SurgeonFinancialScorecardView.css`, `src/components/SurgeonImplantVarianceView.css` *(plus JSX only if needed for non-overlapping class hooks—verify before touching JSX)*
1. **Outer Padding & Overflow Containment:**
   - Reduce `.si-container`, `.sfs-container`, `.siv-container` (`line 12` in each) padding from `24px` to `clamp(8px, 1vw, 12px)` (already inside `.page-body` padding) and add `min-width: 0; max-width: 100%; overflow-x: clip;`.
2. **Wrapping & Search Inputs:**
   - Add `flex-wrap: wrap; gap: 12px;` to `.si-header-banner`, `.sfs-header-banner`, `.siv-header-banner`, `.si-header-actions`, `.sfs-header-actions`, `.siv-header-actions`, `.si-tabs-nav`, `.sfs-tabs-nav`, `.siv-tabs-nav`, `.si-card-header`, `.sfs-card-header`, `.siv-card-header`, and `.si-alert-item`.
   - Change `.si-search-box`, `.sfs-search-box`, `.siv-search-box` `min-width: 260px` to `min-width: min(240px, 100%)`.
3. **Responsive Grid & Modal Breakpoints (`@media`):**
   - `.siv-savings-grid` (`479`): `repeat(auto-fit, minmax(min(320px, 100%), 1fr))`.
   - `.siv-construct-compare` (`515`): add `min-width: 0` on children and collapse to `1fr` at `@media (max-width: 768px)`.
   - `.sfs-waterfall-grid` (`465`): `repeat(auto-fit, minmax(min(300px, 100%), 1fr))`.
   - `.si-radar-grid` (`472`): `repeat(auto-fit, minmax(min(280px, 100%), 1fr))`.
   - Modal KPI grids (`.si-modal-score-banner` `740`, `.sfs-modal-kpi-grid` `732`, `.siv-modal-kpi-grid` `725`) and `.siv-mcompare-box` (`770`): collapse `repeat(4, 1fr)` -> `repeat(2, minmax(0, 1fr))` at `<= 640px` and `1fr` at `<= 420px`; collapse `.siv-mcompare-box` -> `1fr` at `<= 640px`.
4. **Typography Scaling (`--app-font-scale`):**
   - Scale Module 11 `px` font sizes with `calc(<size>px * var(--app-font-scale, 1))` (or `rem` equivalents) while keeping container padding clamped in `px` so `85%–125%` scaling works smoothly without layout blowout.

---

## Dependency Order & Integration
1. **Parallel Batch 1:** Tracks **A**, **B**, **C**, and **D** have **zero overlapping files** and can execute simultaneously.
   - *Coordination note:* Track A and Track B must align on the exact DOM contract for `#asc-brightness-overlay` / `.app-brightness-overlay` so `App.jsx` removes its duplicate JSX node at `2731-2733` and `tests/display-preferences.test.js` validates `displayPreferences.js` instead.
2. **Sequential Gate (Phase 3 Verification):** Runs after all 4 tracks finish.

---

## Verification Criteria
1. **Linting:** `npm run lint` (`eslint .`) passes with 0 errors.
2. **Unit & Static Policy Tests:** `npm test` (`node --test tests/**/*.test.js`, including `tests/display-preferences.test.js`) passes 100%.
3. **Production Build:** `npm run build` (`vite build`) succeeds with 0 errors.
4. **Zero-Purple Audit:** Run regex scan `\b(purple|violet|indigo|fuchsia|magenta)\b` on all newly added/modified lines in `src/index.css` (from `.app-brightness-overlay` onward), `src/App.jsx`, `src/components/CommandCenter.jsx`, `src/components/Settings.jsx`, `src/components/Management.css`, and Module 11 CSS files—must return 0 new violations.
5. **Responsive & Visual Smoke Verification (Browser/DevTools):**
   - Viewports `1440×900`, `1280×800`, `1024×768`, and `768×1024` across `Week` mode, `CommandCenter`, `SurgeonProfilePage`, `Settings`, and Module 11 views (`surgeon_intelligence`, `surgeon_financial_scorecard`, `surgeon_implant_variance`):
     - Zero horizontal scrollbar (`document.documentElement.scrollWidth <= window.innerWidth`).
     - Header title + `tabDataTruthBadge` remain legible and uncrushed; `.header-actions` wraps cleanly; `DatePicker` popper renders above `.page-body` cards in both `light` and `dark` themes without clipping; `.header-display-popover` & `.header-account-dropdown` are unclipped.
     - `fontScale` at `85%` and `125%` and `brightness` at `70%` / `130%` apply across `LoginPage`, `SurgeonPortal`, and `App` without overflowing card/section padding.
