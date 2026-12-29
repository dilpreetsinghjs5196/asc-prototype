#!/usr/bin/env node
/**
 * scripts/sis-chrome-agent/cli.mjs
 * Commands:
 *   node cli.mjs login [--config config.json]
 *   node cli.mjs check --start YYYY-MM-DD [--end YYYY-MM-DD] [--config config.json]
 *   node cli.mjs serve [--config config.json]
 */
import path from 'node:path';
import readline from 'node:readline';
import {
  loadAgentConfig,
  openPersistentSisContext,
  extractSisDateRangeWithPlaywright,
  captureSisTrackerWithPlaywright
} from './agent-core.mjs';
import { startAgentServer } from './server.mjs';

function parseArgs(argv) {
  const args = { cmd: argv[2] || 'help', config: path.resolve('config.json'), start: null, end: null, name: null, pages: 5 };
  for (let i = 3; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--config' && argv[i + 1]) args.config = path.resolve(argv[++i]);
    else if (k === '--start' && argv[i + 1]) args.start = argv[++i];
    else if (k === '--end' && argv[i + 1]) args.end = argv[++i];
    else if (k === '--name' && argv[i + 1]) args.name = argv[++i];
    else if (k === '--pages' && argv[i + 1]) args.pages = Number(argv[++i]) || 5;
  }
  return args;
}

async function runLogin(config) {
  console.log(`[sis-chrome-agent] Opening persistent Chrome profile at ${config.userDataDir}`);
  console.log(`[sis-chrome-agent] Sign in manually to ${config.sisOrigin} (complete MFA/CAPTCHA if prompted).`);
  const context = await openPersistentSisContext(config, { headless: false });
  const page = context.pages()[0] || await context.newPage();
  await page.goto(config.sisOrigin, { waitUntil: 'domcontentloaded' });

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  await new Promise((resolve) => rl.question('Press ENTER once you are signed in and can see the Schedule Grid... ', resolve));
  rl.close();
  await context.close();
  console.log('[sis-chrome-agent] Session profile saved.');
}

async function runCheck(config, start, end) {
  const targetStart = start || new Date().toISOString().slice(0, 10);
  const res = await extractSisDateRangeWithPlaywright(config, targetStart, end || targetStart, {
    saveBatch: true
  });
  if (!res.ok) {
    console.error(`[sis-chrome-agent] Check halted: ${res.error}`);
    process.exitCode = res.authRequired ? 2 : 1;
    return;
  }
  const totalRows = res.data.dayResults.reduce((acc, d) => acc + Number(d.rowCount || 0), 0);
  console.log(`[sis-chrome-agent] Completed ${res.data.startDate}..${res.data.endDate}: ${totalRows} row(s).`);
  if (res.data.batchFile) {
    console.log(`[sis-chrome-agent] Sealed 6.0-batch saved to: ${res.data.batchFile}`);
  }
}

async function runTracker(config, name, pages) {
  if (!name) {
    console.error('[sis-chrome-agent] --name <tracker> is required (e.g. financial_clearance).');
    process.exitCode = 1;
    return;
  }
  const res = await captureSisTrackerWithPlaywright(config, name, { maxPages: pages, saveBatch: true });
  if (!res.ok) {
    console.error(`[sis-chrome-agent] Tracker capture halted: ${res.error}`);
    process.exitCode = res.authRequired ? 2 : 1;
    return;
  }
  console.log(`[sis-chrome-agent] Captured ${res.data.tracker}: ${res.data.rowCount} row(s) across ${res.data.pagesCaptured} page(s).`);
  if (res.data.batchFile) {
    console.log(`[sis-chrome-agent] Sealed 6.0-batch saved to: ${res.data.batchFile}`);
  }
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.cmd === 'help' || !['login', 'check', 'tracker', 'serve'].includes(args.cmd)) {
    console.log('Usage: node cli.mjs <login|check|tracker|serve> [--config config.json] [--start YYYY-MM-DD] [--end YYYY-MM-DD] [--name <tracker>] [--pages 5]');
    return;
  }
  const config = loadAgentConfig(args.config);
  if (args.cmd === 'login') {
    await runLogin(config);
  } else if (args.cmd === 'check') {
    await runCheck(config, args.start, args.end);
  } else if (args.cmd === 'tracker') {
    await runTracker(config, args.name, args.pages);
  } else if (args.cmd === 'serve') {
    startAgentServer(config);
  }
}

main().catch((err) => {
  console.error(`[sis-chrome-agent] Error: ${err?.message || err}`);
  process.exitCode = 1;
});
