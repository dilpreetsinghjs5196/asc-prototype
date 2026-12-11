# ASC Analyst — SIS Complete Companion Chrome Extension (Manifest V3)

On-demand Chrome extension that extracts **OR Block Schedules**, **Surgical Case Logs**, **Preference Cards & Implants**, and **Pre-Op Clearance & Billing Charges** directly from an active, logged-in **SIS Complete** browser tab into ASC Analyst's interactive **Staging Preview & Conflict Diff** queue.

## Security & HIPAA Design
- **On-Click Only (`activeTab`):** Zero background scraping, zero credential storage, zero external network requests. Runs strictly inside the currently active tab when you click **"1. Scan Open SIS Tab"**.
- **Interactive Approval Gate:** Extracted rows are never committed directly to production tables without your explicit diff review and approval inside ASC Analyst.
- **Non-Destructive:** Sync commits only insert new records or merge approved field updates; existing surgical cases are never deleted.

## Install Unpacked in Chrome (30 Seconds)
1. Open Chrome and navigate to `chrome://extensions/`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder: `chrome-extension/`.
4. Open your **SIS Complete** portal tab, log in, and open the schedule/report view you want to extract.
5. Click the **ASC Analyst SIS Extractor** icon in Chrome → **1. Scan Open SIS Tab** → **2. Send to ASC Staging Preview**.
