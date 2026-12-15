// Headless Edge CDP verification for all 73 priority templates (PR-01..PR-73) on
// the isolated synthetic preview (http://localhost:5173/report-preview.html).
// Uses Node 24 built-in fetch + WebSocket (zero external dependencies).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PREVIEW_URL = process.env.PREVIEW_URL || 'http://localhost:5173/report-preview.html';
const OUT_JSON = 'docs/reporting-phase5/evidence/browser-preview-166.json';
const SHOTS_DIR = 'docs/reporting-phase4/screenshots';
fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdpClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const consoleErrors = [];
  const exceptions = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      exceptions.push(msg.params?.exceptionDetails?.text || 'Runtime exception');
    } else if (msg.method === 'Console.messageAdded' && msg.params?.message?.level === 'error') {
      consoleErrors.push(msg.params.message.text);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const mid = ++id;
    pending.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Console.enable');
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'Eval error');
    return r.result?.value;
  };
  return { ws, send, evalJs, consoleErrors, exceptions };
}

const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-edge-'));
const port = 9231;
const edge = spawn(EDGE, [
  '--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`,
  `--user-data-dir=${userDir}`, '--window-size=1440,960', PREVIEW_URL,
], { stdio: 'ignore' });

try {
  let target = null;
  for (let i = 0; i < 30; i += 1) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
      target = list.find((t) => t.type === 'page' && t.url.includes('report-preview'));
      if (target) break;
    } catch { /* wait */ }
    await sleep(300);
  }
  if (!target) throw new Error('Headless Edge failed to open report-preview.html');

  const cdp = await cdpClient(target.webSocketDebuggerUrl);
  await sleep(1500);

  const headerText = await cdp.evalJs(`document.body.innerText.slice(0, 400)`);
  const results = [];
  const captureIds = new Set(['PR-11', 'PR-26', 'PR-30', 'PR-34', 'PR-37', 'PR-60', 'PR-71']);

  for (let n = 1; n <= 166; n += 1) {
    const rid = `PR-${String(n).padStart(2, '0')}`;
    const info = await cdp.evalJs(`(() => {
      const btns = [...document.querySelectorAll('ul button')];
      const b = btns.find((x) => x.innerText.includes(${JSON.stringify(rid)}));
      if (!b) return { found: false };
      b.click();
      return { found: true };
    })()`);
    await sleep(60);
    const previewRes = await cdp.evalJs(`(() => {
      const p = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === 'Preview');
      if (!p) return { previewBtn: false };
      p.click();
      return { previewBtn: true };
    })()`);
    await sleep(90);
    const dom = await cdp.evalJs(`(() => {
      const h3 = document.querySelector('.rc-detail-title, h3')?.innerText || '';
      const kpis = document.querySelectorAll('.rc-kpi-card, .card .card').length;
      const tables = document.querySelectorAll('table.rc-table, table.data-table').length;
      const text = document.body.innerText;
      return { h3, kpis, tables, hasMethod: text.includes('Source data & calculation methodology'), hasError: text.includes('Report could not be generated') };
    })()`);

    if (captureIds.has(rid)) {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS_DIR, `${rid}.png`), Buffer.from(shot.data, 'base64'));
    }
    results.push({ reportId: rid, ...info, ...previewRes, ...dom });
  }

  // Test permission simulation: switch synthetic user to Vic Viewer (syn-viewer) on PR-71 (EXECUTIVE)
  const permCheck = await cdp.evalJs(`(() => {
    const sel = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'syn-viewer'));
    if (!sel) return { switched: false };
    sel.value = 'syn-viewer';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return { switched: true, deniedMsg: document.body.innerText.includes('does not have EXECUTIVE report access') };
  })()`);

  // Verify Data Readiness Center tab renders all 13 input groups
  const readinessCheck = await cdp.evalJs(`(() => {
    const tab = [...document.querySelectorAll('button[role="tab"]')].find((b) => b.innerText.includes('Data Readiness Center'));
    if (!tab) return { found: false };
    tab.click();
    return { found: true, rows: document.querySelectorAll('.rc-readiness-panel tbody tr').length };
  })()`);

  const summary = {
    url: PREVIEW_URL,
    headerSnippet: headerText.replace(/\s+/g, ' ').slice(0, 200),
    totalTested: results.length,
    renderedOk: results.filter((r) => r.found && r.previewBtn && !r.hasError && r.tables >= 1).length,
    failures: results.filter((r) => !r.found || !r.previewBtn || r.hasError || r.tables < 1),
    permissionSimulation: permCheck,
    readinessCenter: readinessCheck,
    consoleErrors: cdp.consoleErrors,
    exceptions: cdp.exceptions,
    results,
  };
  fs.writeFileSync(OUT_JSON, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({
    totalTested: summary.totalTested,
    renderedOk: summary.renderedOk,
    failures: summary.failures.length,
    permissionSimulation: summary.permissionSimulation,
    readinessCenter: summary.readinessCenter,
    consoleErrors: summary.consoleErrors.length,
    exceptions: summary.exceptions.length,
  }));
  cdp.ws.close();
} finally {
  edge.kill();
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch { /* ignore */ }
}
