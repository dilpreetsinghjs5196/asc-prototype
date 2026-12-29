# Hostinger Security Headers Guide

> Implemented in [public/.htaccess](public/.htaccess) and verified copied to **`dist/.htaccess` (`HTACCESS_IN_DIST: true`)**.

## 1. Configured Security Headers
| Header | Value | Purpose |
|---|---|---|
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | Forces HTTPS after TLS is confirmed active |
| `X-Content-Type-Options` | `nosniff` | Prevents MIME-type confusion attacks |
| `X-Frame-Options` | `DENY` | Prevents clickjacking |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Limits cross-origin referrer leakage |
| `Permissions-Policy` | `camera=(), geolocation=(), payment=(), usb=(), microphone=(self)` | Locks unused APIs while preserving Assistant SHA Live Voice mic on `self` |
| `Cross-Origin-Opener-Policy` | `same-origin-allow-popups` | Safe isolation while allowing print/export popups |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' blob:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://generativelanguage.googleapis.com wss://generativelanguage.googleapis.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests` | Blocks unauthorized scripts/objects/frames while supporting Supabase, Gemini, Google Fonts (`Inter`), and Blob PDF/Excel/CSV downloads |

## 2. Caching, Compression & Dotfile Protection
- **Immutable static assets** (`js`, `css`, `svg`, `png`, `jpg`, `webp`, `woff2`): `public, max-age=31536000, immutable`.
- **HTML entry (`index.html`):** `no-store, no-cache, must-revalidate, max-age=0` (prevents stale chunk mismatches after deploys).
- **Lazy JSON (`/data/assistant-voice-commands-10k.json`):** `public, max-age=3600`.
- **Dotfile denial:** Blocks direct HTTP reads of `.env`, `.git`, `.htaccess`, `.htpasswd`.
- **Deflate compression:** Enabled for HTML, CSS, JS, JSON, and SVG.
- **SPA Rewrite Fallback:** Preserves real static files (including `/data/*.json`) and routes unknown paths to `/index.html`.

## 3. Compatibility Checklist (Verify on Staging Before Enforcing Production)
- [ ] Supabase Auth login / session refresh (`connect-src https://*.supabase.co wss://*.supabase.co`).
- [ ] Gemini Edge Function proxy calls (`https://*.supabase.co/functions/v1/*`).
- [ ] Google Fonts `Inter` loads cleanly (`fonts.googleapis.com` / `fonts.gstatic.com`).
- [ ] Recharts SVG charts render and interactive tooltips work (`style-src 'unsafe-inline'`).
- [ ] Report Center PDF / Excel / CSV downloads & Print window (`blob:` / `same-origin-allow-popups`).
- [ ] Lazy-loaded route chunks & `/data/assistant-voice-commands-10k.json` return `200`.
- [ ] Assistant SHA microphone prompt works (`microphone=(self)`).
- [ ] **Tip:** Deploy first with `Content-Security-Policy-Report-Only` on staging if any third-party script or browser extension triggers console CSP reports.

## 4. Verification Command (After Staging Upload)
```bash
curl -sI https://<staging-domain>/ | grep -iE "strict-transport|content-security|x-frame|x-content-type|referrer-policy|permissions-policy"
```
**Status:** Ready locally (`dist/.htaccess` present); **not yet verified against live Hostinger Apache headers** because staging upload requires user authorization.
