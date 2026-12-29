import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VOICE_COMMAND_CATEGORIES } from '../src/data/assistantVoiceCommandsCatalog.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcPath = path.join(rootDir, 'ASCANALYST_10000_Voice_Assistant_Questions.md');
const outPath = path.join(rootDir, 'public', 'data', 'assistant-voice-commands-10k.json');

const categoryById = new Map(VOICE_COMMAND_CATEGORIES.map((c) => [c.id, c]));

const raw = fs.readFileSync(srcPath, 'utf8');
const lines = raw.split(/\r?\n/);

const modules = [];
const items = [];
let currentModule = null;
let currentIntentIdx = -1;

for (const line of lines) {
  const modMatch = line.match(/^## (\d{2})\.\s+(.+?)\s*\(\d+\s+questions\)\s*$/);
  if (modMatch) {
    const id = Number(modMatch[1]);
    const cat = categoryById.get(id);
    currentModule = {
      id,
      code: modMatch[1],
      title: modMatch[2].trim(),
      sectionId: cat?.sectionId || '',
      domainKey: cat?.domainKey || '',
      dataStatus: cat?.dataStatus || 'live',
      note: cat?.note || '',
      roles: '',
      intents: []
    };
    currentIntentIdx = -1;
    modules.push(currentModule);
    continue;
  }

  if (currentModule && !currentModule.roles && line.startsWith('**Proposed authorized roles:**')) {
    currentModule.roles = line.replace('**Proposed authorized roles:**', '').trim();
    continue;
  }

  const intentMatch = line.match(/^### (M\d{2}-I\d{2})\s+[—–-]\s+(.+?)\s*$/);
  if (intentMatch && currentModule) {
    currentIntentIdx = currentModule.intents.length;
    currentModule.intents.push({
      code: intentMatch[1],
      title: intentMatch[2].trim()
    });
    continue;
  }

  const qMatch = line.match(/^- \*\*(ASC-Q\d{5})\*\*\s+[—–-]\s+(.+?)\s*$/);
  if (qMatch && currentModule && currentIntentIdx >= 0) {
    items.push([qMatch[1], currentModule.id, currentIntentIdx, qMatch[2].trim()]);
  }
}

if (modules.length !== 40 || items.length !== 10000) {
  throw new Error(`Expected 40 modules and 10000 questions, got ${modules.length} modules and ${items.length} questions.`);
}

const payload = {
  version: 1,
  source: 'ASCANALYST_10000_Voice_Assistant_Questions.md',
  total: items.length,
  moduleCount: modules.length,
  intentCount: modules.reduce((sum, m) => sum + m.intents.length, 0),
  modules,
  items
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(payload), 'utf8');
const bytes = fs.statSync(outPath).size;
console.log(`Generated ${outPath}: ${modules.length} modules, ${payload.intentCount} intents, ${items.length} questions (${(bytes / 1024).toFixed(1)} KB).`);
